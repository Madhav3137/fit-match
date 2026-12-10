import { SizeChartData, SizeRow, MeasurementSemantics } from "./types";
import { DimensionKey } from "../sizing/weights";
import { normalizeGarmentMeasure } from "../sizing/ease";

export const BODY_PLAUSIBLE_LIMITS_CM: Record<string, { min: number; max: number }> = {
  chest: { min: 50, max: 200 },
  waist: { min: 40, max: 200 },
  hip: { min: 50, max: 220 },
  shoulder: { min: 25, max: 75 },
  inseam: { min: 40, max: 120 },
  outseam: { min: 60, max: 160 },
  height: { min: 100, max: 250 },
};

export const GARMENT_CIRCUMFERENCE_LIMITS_CM: Record<string, { min: number; max: number }> = {
  chest: { min: 50, max: 240 },
  waist: { min: 40, max: 240 },
  hip: { min: 50, max: 250 },
  shoulder: { min: 25, max: 80 },
  inseam: { min: 40, max: 120 },
  outseam: { min: 60, max: 160 },
  length: { min: 30, max: 200 },
};

export const GARMENT_FLAT_WIDTH_LIMITS_CM: Record<string, { min: number; max: number }> = {
  chest: { min: 25, max: 120 },
  waist: { min: 20, max: 120 },
  hip: { min: 25, max: 130 },
  shoulder: { min: 25, max: 80 },
  inseam: { min: 40, max: 120 },
  outseam: { min: 60, max: 160 },
  length: { min: 30, max: 200 },
};

const INCH_TO_CM = 2.54;

export interface ChartValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
  normalizedChart?: SizeChartData;
}

/**
 * Validates, normalizes to cm, and checks physical realism of a size chart according to measurement semantics.
 * Never silently skips invalid size rows; flags any malformed row as an error.
 */
export function validateAndNormalizeSizeChart(chart: SizeChartData): ChartValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!chart) {
    return { isValid: false, errors: ["Size chart data is null or undefined."], warnings };
  }

  if (!chart.sizes || !Array.isArray(chart.sizes) || chart.sizes.length === 0) {
    return { isValid: false, errors: ["Size chart contains no size rows."], warnings };
  }

  const isInch = chart.unit === "in";
  const scale = isInch ? INCH_TO_CM : 1.0;

  const normalizedSizes: SizeRow[] = [];

  for (let i = 0; i < chart.sizes.length; i++) {
    const rawRow = chart.sizes[i];
    if (!rawRow || !rawRow.label || rawRow.label.trim() === "") {
      errors.push(`Size row at index ${i} is missing a size label.`);
      continue;
    }

    const label = rawRow.label.trim();
    let validDimensionsCount = 0;

    const normalizedRow: SizeRow = {
      label,
      source: rawRow.source || (chart.provenance?.sourceType === "manual" ? "manual" : "brand_chart"),
      sourceUrl: rawRow.sourceUrl || chart.provenance?.sourceUrl,
      legMeasurementType: rawRow.legMeasurementType,
    };

    if (chart.type === "body_ranges") {
      const bodyRanges: NonNullable<SizeRow["bodyRanges"]> = {};
      const ranges = rawRow.bodyRanges || {};

      for (const [key, range] of Object.entries(ranges)) {
        const dim = key as DimensionKey;
        if (!range) continue;

        const hasMin = range.min !== undefined && range.min !== null && !isNaN(range.min);
        const hasMax = range.max !== undefined && range.max !== null && !isNaN(range.max);

        if (hasMin !== hasMax) {
          errors.push(
            `Size "${label}" has incomplete range for ${dim}: both min and max are required.`
          );
          continue;
        }

        if (hasMin && hasMax) {
          if (!Number.isFinite(range.min) || !Number.isFinite(range.max)) {
            errors.push(`Size "${label}" has non-finite values for ${dim}.`);
            continue;
          }
          if (range.min <= 0 || range.max <= 0) {
            errors.push(`Size "${label}" has non-positive bounds for ${dim}.`);
            continue;
          }
          if (range.min > range.max) {
            errors.push(
              `Size "${label}" has reversed bounds for ${dim}: min (${range.min}) exceeds max (${range.max}).`
            );
            continue;
          }

          const minCm = Math.round(range.min * scale * 10) / 10;
          const maxCm = Math.round(range.max * scale * 10) / 10;

          const limit = BODY_PLAUSIBLE_LIMITS_CM[dim];
          if (limit) {
            if (minCm < limit.min || maxCm > limit.max) {
              errors.push(
                `Size "${label}" has physically implausible body ${dim} range (${minCm}–${maxCm} cm). Plausible adult bounds: ${limit.min}–${limit.max} cm.`
              );
              continue;
            }
          }

          bodyRanges[dim] = { min: minCm, max: maxCm };
          validDimensionsCount++;
        }
      }

      if (validDimensionsCount === 0) {
        errors.push(`Size "${label}" has no valid body measurement ranges.`);
      } else {
        normalizedRow.bodyRanges = bodyRanges;
      }
    } else if (chart.type === "garment_measures") {
      const garmentMeasures: NonNullable<SizeRow["garmentMeasures"]> = {};
      const garmentMeasureSemantics: NonNullable<SizeRow["garmentMeasureSemantics"]> = {};
      const normalizedFromFlatWidth: NonNullable<SizeRow["normalizedFromFlatWidth"]> = {};
      const measures = rawRow.garmentMeasures || {};
      const semanticsMap = rawRow.garmentMeasureSemantics || {};
      const alreadyNormalizedMap = rawRow.normalizedFromFlatWidth || {};

      for (const [key, rawVal] of Object.entries(measures)) {
        const dim = key as keyof NonNullable<SizeRow["garmentMeasures"]>;
        if (rawVal === undefined || rawVal === null || isNaN(rawVal)) continue;

        if (!Number.isFinite(rawVal)) {
          errors.push(`Size "${label}" has non-finite garment measurement for ${dim}.`);
          continue;
        }

        if (rawVal <= 0) {
          errors.push(`Size "${label}" has non-positive measurement for ${dim}.`);
          continue;
        }

        const rawCm = Math.round(rawVal * scale * 10) / 10;
        const sem: MeasurementSemantics = semanticsMap[dim] || "unknown";
        const alreadyDoubled = Boolean(alreadyNormalizedMap[dim]);

        // Check plausibility bounds specific to finished garment and semantics
        // If already normalized from flat_width to circumference, validate against circumference limits
        const limits =
          sem === "flat_width" && !alreadyDoubled
            ? GARMENT_FLAT_WIDTH_LIMITS_CM
            : GARMENT_CIRCUMFERENCE_LIMITS_CM;
        const limit = limits[dim];
        if (limit) {
          if (rawCm < limit.min || rawCm > limit.max) {
            errors.push(
              `Size "${label}" has implausible finished garment ${dim} (${rawCm} cm, semantics: ${sem}). Plausible limits: ${limit.min}–${limit.max} cm.`
            );
            continue;
          }
        }

        if (alreadyDoubled) {
          garmentMeasures[dim] = rawCm;
          garmentMeasureSemantics[dim] = sem;
          normalizedFromFlatWidth[dim] = true;
        } else {
          const norm = normalizeGarmentMeasure(rawCm, dim as DimensionKey, sem);
          garmentMeasures[dim] = norm.normalizedCm;
          garmentMeasureSemantics[dim] = sem;
          if (norm.wasDoubled) {
            normalizedFromFlatWidth[dim] = true;
          }
        }
        validDimensionsCount++;
      }

      if (validDimensionsCount === 0) {
        errors.push(`Size "${label}" has no valid finished garment measurements.`);
      } else {
        normalizedRow.garmentMeasures = garmentMeasures;
        normalizedRow.garmentMeasureSemantics = garmentMeasureSemantics;
        if (Object.keys(normalizedFromFlatWidth).length > 0) {
          normalizedRow.normalizedFromFlatWidth = normalizedFromFlatWidth;
        }
      }
    } else {
      errors.push(`Unsupported size chart type: "${chart.type}". Expected "body_ranges" or "garment_measures".`);
    }

    normalizedSizes.push(normalizedRow);
  }

  // Provenance & verification integrity
  const sourceType = chart.provenance?.sourceType || "manual";
  let isEstimate = chart.provenance?.isEstimate ?? false;
  let verifiedAt = chart.provenance?.verifiedAt;

  if (sourceType === "manual") {
    isEstimate = true;
    verifiedAt = undefined; // Never populate verifiedAt for manual entries
    warnings.push("Manual size chart is an unverified user-provided estimate.");
  } else if (sourceType === "brand") {
    warnings.push("Brand-level chart is generic across styles; fit may vary by specific cut.");
  }

  if (errors.length > 0) {
    return {
      isValid: false,
      errors,
      warnings,
    };
  }

  const normalizedChart: SizeChartData = {
    type: chart.type,
    unit: "cm",
    originalUnit: chart.originalUnit || chart.unit,
    category: chart.category || "top",
    sizes: normalizedSizes,
    provenance: {
      sourceType,
      sourceUrl: chart.provenance?.sourceUrl,
      verifiedAt,
      isEstimate,
      isVerified: chart.provenance?.isVerified,
      verificationEvidence: chart.provenance?.verificationEvidence,
      extractionMethod: chart.provenance?.extractionMethod,
    },
  };

  return {
    isValid: true,
    errors: [],
    warnings,
    normalizedChart,
  };
}
