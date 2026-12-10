import { GarmentCategory, SizeChartData, SizeRow, MeasurementSemantics } from "../retailers/types";
import {
  BodyProfile,
  FitBreakdownItem,
  AlternativeSize,
  RecommendationResult,
  FitPreference,
  MeasurementCoverage,
  SizeComparisonDimension,
} from "./types";
import {
  DimensionKey,
  DIMENSION_SCALES,
  DIMENSION_LABELS,
  renormalizeWeights,
} from "./weights";
import {
  evaluateGarmentMeasure,
  normalizeGarmentMeasure,
  getEaseAllowance,
} from "./ease";
import { validateAndNormalizeSizeChart } from "../retailers/chart-validator";

const MAX_PENALTY_CAP = 3.0;

function isPositiveFinite(val: unknown): val is number {
  return typeof val === "number" && Number.isFinite(val) && val > 0;
}

/**
 * Calculates range penalty for a measurement against an interval [min, max].
 * Returns 0 if within range, or normalized distance outside range.
 */
export function calculateRangePenalty(
  userVal: number,
  min: number,
  max: number,
  scale: number
): { penalty: number; deltaCm: number; status: "ideal" | "snug" | "loose" } {
  if (userVal >= min && userVal <= max) {
    return { penalty: 0, deltaCm: 0, status: "ideal" };
  }

  if (userVal > max) {
    const delta = userVal - max;
    const rawPenalty = delta / scale;
    return {
      penalty: Math.min(MAX_PENALTY_CAP, rawPenalty),
      deltaCm: Math.round(delta * 10) / 10,
      status: "snug", // User is larger than size bounds
    };
  }

  const delta = min - userVal;
  const rawPenalty = delta / scale;
  return {
    penalty: Math.min(MAX_PENALTY_CAP, rawPenalty),
    deltaCm: Math.round(-delta * 10) / 10,
    status: "loose", // User is smaller than size bounds
  };
}

/**
 * Builds a transparent size comparison table comparing user body dimensions,
 * recommended garment measurements, applied ease allowances, differences, and adjacent sizes.
 */
export function buildComparisonTable(
  category: GarmentCategory,
  profile: BodyProfile,
  sizes: SizeRow[],
  bestSize: SizeRow | undefined,
  breakdowns: FitBreakdownItem[],
  preference: FitPreference,
  isGarmentMeasureChart: boolean
): SizeComparisonDimension[] {
  const dimensions: ("chest" | "waist" | "hip" | "shoulder" | "inseam" | "outseam")[] = [
    "chest",
    "waist",
    "hip",
    "shoulder",
    "inseam",
    "outseam",
  ];
  const bestIdx = bestSize ? sizes.findIndex((s) => s.label === bestSize.label) : -1;
  const smallerSize = bestIdx > 0 ? sizes[bestIdx - 1] : null;
  const largerSize = bestIdx >= 0 && bestIdx < sizes.length - 1 ? sizes[bestIdx + 1] : null;

  const result: SizeComparisonDimension[] = [];

  for (const dim of dimensions) {
    const userVal = (profile as any)[dim + "Cm"] as number | undefined | null;
    const breakdown = breakdowns.find((b) => b.dimension === dim);

    let recMeasureCm: number | null = null;
    let recBodyRange: { min: number; max: number } | null = null;
    let appliedEaseCm: number | null = null;
    let semantics: MeasurementSemantics = "circumference";
    let isDoubled = false;
    let smallerVal: number | null = null;
    let largerVal: number | null = null;

    if (bestSize) {
      if (isGarmentMeasureChart) {
        const rawRec = bestSize.garmentMeasures?.[dim];
        semantics = bestSize.garmentMeasureSemantics?.[dim] || "unknown";
        if (typeof rawRec === "number" && !isNaN(rawRec)) {
          recMeasureCm = Math.round(rawRec * 10) / 10;
          isDoubled = semantics === "flat_width";

          const easeModel = getEaseAllowance(category, dim, preference);
          if (easeModel) {
            appliedEaseCm = easeModel.targetEaseCm;
          }
        }

        if (smallerSize && typeof smallerSize.garmentMeasures?.[dim] === "number") {
          smallerVal = Math.round(smallerSize.garmentMeasures[dim]! * 10) / 10;
        }
        if (largerSize && typeof largerSize.garmentMeasures?.[dim] === "number") {
          largerVal = Math.round(largerSize.garmentMeasures[dim]! * 10) / 10;
        }
      } else {
        const range = bestSize.bodyRanges?.[dim];
        if (range) {
          recBodyRange = { min: range.min, max: range.max };
          recMeasureCm = Math.round(((range.min + range.max) / 2) * 10) / 10;
        }
        if (smallerSize?.bodyRanges?.[dim]) {
          smallerVal = Math.round(((smallerSize.bodyRanges[dim]!.min + smallerSize.bodyRanges[dim]!.max) / 2) * 10) / 10;
        }
        if (largerSize?.bodyRanges?.[dim]) {
          largerVal = Math.round(((largerSize.bodyRanges[dim]!.min + largerSize.bodyRanges[dim]!.max) / 2) * 10) / 10;
        }
      }
    }

    let fitStatus: "ideal" | "snug" | "loose" | "unavailable" = "unavailable";
    let fitInterpretation = "";
    let deltaCm: number | null = null;

    if (breakdown) {
      fitStatus = breakdown.status;
      deltaCm = breakdown.deltaCm;
      fitInterpretation = breakdown.explanation;
    } else if (!userVal) {
      fitStatus = "unavailable";
      fitInterpretation = "Measurement unavailable in user profile";
    } else if (recMeasureCm === null) {
      fitStatus = "unavailable";
      fitInterpretation = "Garment specification not published in chart";
    } else {
      fitStatus = "unavailable";
      fitInterpretation = "Model unavailable for this dimension";
    }

    result.push({
      dimension: dim,
      label: DIMENSION_LABELS[dim] || dim,
      userBodyCm: userVal ?? null,
      recommendedGarmentMeasureCm: recMeasureCm,
      recommendedBodyRange: recBodyRange,
      appliedEaseCm,
      deltaCm,
      fitStatus,
      fitInterpretation,
      semantics,
      isDoubled,
      adjacentSmallerMeasureCm: smallerVal,
      adjacentLargerMeasureCm: largerVal,
    });
  }

  return result;
}

export function buildCoverage(
  category: GarmentCategory,
  profile: BodyProfile,
  sizes: SizeRow[],
  breakdowns: FitBreakdownItem[],
  isGarmentMeasureChart: boolean
): MeasurementCoverage {
  const evaluatedDimensions = breakdowns.map((b) => b.dimension as DimensionKey);
  const missingRequired: string[] = [];
  const missingOptional: string[] = [];

  if (category === "top" || category === "outerwear") {
    if (!profile.chestCm) missingRequired.push("chest");
    if (!profile.waistCm) missingRequired.push("waist");
    if (!profile.shoulderCm) missingOptional.push("shoulder");
  } else if (category === "trousers") {
    if (!profile.waistCm) missingRequired.push("waist");
    if (!profile.inseamCm) missingOptional.push("inseam");
    if (!profile.outseamCm) missingOptional.push("outseam");
    if (!profile.hipCm) missingOptional.push("hip");
  } else if (category === "dress") {
    if (!profile.chestCm) missingRequired.push("chest");
    if (!profile.waistCm) missingRequired.push("waist");
    if (!profile.hipCm) missingRequired.push("hip");
  }

  const availableDimsInChart = new Set<string>();
  for (const s of sizes) {
    const sourceObj = isGarmentMeasureChart ? s.garmentMeasures : s.bodyRanges;
    if (!sourceObj) continue;
    for (const [k, v] of Object.entries(sourceObj)) {
      if (v !== undefined && v !== null) {
        availableDimsInChart.add(k);
      }
    }
  }

  return {
    evaluatedDimensions,
    missingRequiredDimensions: missingRequired,
    missingOptionalDimensions: missingOptional,
    totalAvailableInChart: availableDimsInChart.size,
  };
}

/**
 * Pure, deterministic size recommendation engine.
 * Distinguishes between body range matching and garment measurement ease matching.
 */
export function matchSize(
  profile: BodyProfile,
  inputChart: SizeChartData,
  fitPreferenceOverride?: FitPreference
): RecommendationResult {
  const disclaimer =
    "FITMATCH sizing guidance is an algorithmic estimate based on published retailer charts and physical dimensions. It does not constitute a legal or contractual fit guarantee.";

  const preference = fitPreferenceOverride || profile.fitPreference || "regular";

  // Validate and normalize chart dimensions to cm according to measurement semantics
  const validation = validateAndNormalizeSizeChart(inputChart);
  if (!validation.isValid || !validation.normalizedChart) {
    return {
      status: "insufficient_data",
      alternatives: [],
      confidence: "low",
      confidenceExplanation: "The size chart contains invalid or unparseable dimensional definitions.",
      reasons: validation.errors.length > 0
        ? validation.errors
        : ["The size chart contains invalid or unparseable dimensional definitions."],
      missingMeasurements: [],
      chartSource: inputChart?.provenance?.sourceType || "unknown",
      isVerified: false,
      disclaimer,
      fitBreakdown: [],
      coverage: {
        evaluatedDimensions: [],
        missingRequiredDimensions: [],
        missingOptionalDimensions: [],
        totalAvailableInChart: 0,
      },
      comparisonTable: [],
    };
  }

  const chart = validation.normalizedChart;
  const category = chart.category || "top";
  const sizes = chart.sizes;

  // 1. Identify category required dimensions
  const hasChest = isPositiveFinite(profile.chestCm);
  const hasWaist = isPositiveFinite(profile.waistCm);
  const hasHip = isPositiveFinite(profile.hipCm);

  const missingMeasurements: string[] = [];
  if (category === "top" || category === "outerwear" || category === "other") {
    if (!hasChest && !hasWaist) {
      missingMeasurements.push("chest", "waist");
    }
  } else if (category === "trousers") {
    if (!hasWaist) {
      missingMeasurements.push("waist");
    }
  } else if (category === "dress") {
    if (!hasChest && !hasWaist && !hasHip) {
      missingMeasurements.push("chest", "waist");
    }
  }

  if (missingMeasurements.length > 0) {
    return {
      status: "insufficient_data",
      alternatives: [],
      confidence: "low",
      confidenceExplanation: `Key required dimensions (${missingMeasurements.join(", ")}) missing from user profile.`,
      reasons: [
        `Your profile is missing required measurements (${missingMeasurements.join(", ")}) for ${category} evaluation.`,
      ],
      missingMeasurements,
      chartSource: chart.provenance?.sourceType || "unknown",
      isVerified: false,
      disclaimer,
      fitBreakdown: [],
      coverage: {
        evaluatedDimensions: [],
        missingRequiredDimensions: missingMeasurements,
        missingOptionalDimensions: [],
        totalAvailableInChart: sizes.length > 0 ? Object.keys(sizes[0].garmentMeasures || sizes[0].bodyRanges || {}).length : 0,
      },
      comparisonTable: [],
    };
  }

  // 2. Score each candidate size
  const candidateScores: Array<{
    size: SizeRow;
    totalPenalty: number;
    centralityDistance: number;
    originalIndex: number;
    breakdowns: FitBreakdownItem[];
    evaluatedDimensionsCount: number;
  }> = [];

  const isGarmentMeasureChart = chart.type === "garment_measures";

  for (let sizeIdx = 0; sizeIdx < sizes.length; sizeIdx++) {
    const sizeRow = sizes[sizeIdx];
    const sizeBreakdowns: FitBreakdownItem[] = [];

    if (!isGarmentMeasureChart) {
      // === BODY RANGES MATCHING ===
      const ranges = sizeRow.bodyRanges;
      if (!ranges) continue;

      const activeDims: DimensionKey[] = [];
      const dimValues: Partial<Record<DimensionKey, { userVal: number; min: number; max: number }>> = {};

      const checkDim = (key: DimensionKey, userVal?: number | null) => {
        if (isPositiveFinite(userVal)) {
          const range = ranges[key];
          if (range && range.min !== undefined && range.max !== undefined && range.max >= range.min) {
            activeDims.push(key);
            dimValues[key] = { userVal, min: range.min, max: range.max };
          }
        }
      };

      checkDim("height", profile.heightCm);
      checkDim("chest", profile.chestCm);
      checkDim("waist", profile.waistCm);
      checkDim("hip", profile.hipCm);
      checkDim("shoulder", profile.shoulderCm);
      checkDim("inseam", profile.inseamCm);
      checkDim("outseam", profile.outseamCm);

      if (activeDims.length === 0) continue;

      const weights = renormalizeWeights(category, activeDims);
      let sizePenalty = 0;
      let centralityAccum = 0;

      for (const dim of activeDims) {
        const data = dimValues[dim]!;
        const scale = DIMENSION_SCALES[dim];
        const weight = weights[dim] || 0;

        const { penalty, deltaCm, status } = calculateRangePenalty(
          data.userVal,
          data.min,
          data.max,
          scale
        );

        const midpoint = (data.min + data.max) / 2;
        centralityAccum += (Math.abs(data.userVal - midpoint) / scale) * weight;

        // Fit preference calibration for body ranges
        let adjustedPenalty = penalty;
        if (preference === "slim") {
          if (status === "snug") adjustedPenalty += 0.12;
          if (status === "loose") adjustedPenalty += 0.08;
        } else if (preference === "relaxed") {
          if (status === "snug") adjustedPenalty += 0.25;
          if (status === "loose") adjustedPenalty = Math.max(0, adjustedPenalty - 0.05);
        }

        sizePenalty += adjustedPenalty * weight;

        let explanation = "";
        if (status === "ideal") {
          explanation = `Your ${data.userVal}cm ${DIMENSION_LABELS[dim].toLowerCase()} falls comfortably within the ${data.min}–${data.max}cm range.`;
        } else if (status === "snug") {
          explanation = `Your ${data.userVal}cm ${DIMENSION_LABELS[dim].toLowerCase()} exceeds size bounds by ${deltaCm}cm.`;
        } else {
          explanation = `Your ${data.userVal}cm ${DIMENSION_LABELS[dim].toLowerCase()} is ${Math.abs(deltaCm)}cm below lower boundary.`;
        }

        sizeBreakdowns.push({
          dimension: dim,
          label: DIMENSION_LABELS[dim],
          userValueCm: data.userVal,
          rangeMinCm: data.min,
          rangeMaxCm: data.max,
          status,
          deltaCm,
          explanation,
        });
      }

      candidateScores.push({
        size: sizeRow,
        totalPenalty: Math.round(sizePenalty * 1000) / 1000,
        centralityDistance: Math.round(centralityAccum * 10000) / 10000,
        originalIndex: sizeIdx,
        breakdowns: sizeBreakdowns,
        evaluatedDimensionsCount: activeDims.length,
      });
    } else {
      // === GARMENT MEASUREMENTS WITH EASE ALLOWANCE MATCHING ===
      const measures = sizeRow.garmentMeasures;
      if (!measures) continue;

      const semanticsMap = sizeRow.garmentMeasureSemantics || {};
      const candidateDims: DimensionKey[] = [];
      const dimEvaluations: Partial<Record<DimensionKey, { userVal: number; garmentVal: number; evaluation: any; wasHalf: boolean }>> = {};

      const checkGarmentDim = (key: Exclude<DimensionKey, "height">, userVal?: number | null) => {
        if (isPositiveFinite(userVal)) {
          const garmentVal = measures[key];
          if (isPositiveFinite(garmentVal)) {
            const evaluation = evaluateGarmentMeasure(
              userVal,
              garmentVal,
              key,
              category,
              preference
            );

            // Only evaluate dimensions that have validated model support
            if (evaluation.supported) {
              candidateDims.push(key);
              dimEvaluations[key] = {
                userVal,
                garmentVal,
                evaluation,
                wasHalf: semanticsMap[key] === "flat_width",
              };
            }
          }
        }
      };

      checkGarmentDim("chest", profile.chestCm);
      checkGarmentDim("waist", profile.waistCm);
      checkGarmentDim("hip", profile.hipCm);
      checkGarmentDim("shoulder", profile.shoulderCm);
      checkGarmentDim("inseam", profile.inseamCm);
      checkGarmentDim("outseam", profile.outseamCm);

      if (candidateDims.length === 0) continue;

      const weights = renormalizeWeights(category, candidateDims);
      let sizePenalty = 0;
      let centralityAccum = 0;

      for (const dim of candidateDims) {
        const item = dimEvaluations[dim]!;
        const weight = weights[dim] || 0;
        const evaluation = item.evaluation;
        const scale = DIMENSION_SCALES[dim] || 6.0;

        sizePenalty += evaluation.penalty * weight;
        centralityAccum += (Math.abs(evaluation.actualEaseCm - evaluation.targetEaseCm) / scale) * weight;

        const extraNote = item.wasHalf ? " (flat width explicitly doubled to circumference)" : "";

        sizeBreakdowns.push({
          dimension: dim,
          label: DIMENSION_LABELS[dim],
          userValueCm: item.userVal,
          rangeMinCm: item.garmentVal,
          rangeMaxCm: item.garmentVal,
          status: evaluation.status,
          deltaCm: evaluation.deltaCm,
          explanation: evaluation.explanation + extraNote,
        });
      }

      candidateScores.push({
        size: sizeRow,
        totalPenalty: Math.round(sizePenalty * 1000) / 1000,
        centralityDistance: Math.round(centralityAccum * 10000) / 10000,
        originalIndex: sizeIdx,
        breakdowns: sizeBreakdowns,
        evaluatedDimensionsCount: candidateDims.length,
      });
    }
  }

  if (candidateScores.length === 0) {
    return {
      status: "insufficient_data",
      alternatives: [],
      confidence: "low",
      confidenceExplanation: "No sizes in the chart contained supported dimensional specifications matching your profile.",
      reasons: ["No sizes in the chart contained supported dimensional specifications matching your profile."],
      missingMeasurements: [],
      chartSource: chart.provenance?.sourceType || "unknown",
      isVerified: false,
      disclaimer,
      fitBreakdown: [],
      coverage: buildCoverage(category, profile, sizes, [], isGarmentMeasureChart),
      comparisonTable: [],
    };
  }

  // 3. Rank sizes deterministically by penalty, coverage, centrality, and preference tie-break
  candidateScores.sort((a, b) => {
    const penaltyDiff = a.totalPenalty - b.totalPenalty;
    if (Math.abs(penaltyDiff) > 1e-6) return penaltyDiff;

    const covDiff = b.evaluatedDimensionsCount - a.evaluatedDimensionsCount;
    if (covDiff !== 0) return covDiff;

    const centDiff = a.centralityDistance - b.centralityDistance;
    if (Math.abs(centDiff) > 1e-6) return centDiff;

    if (preference === "relaxed") return b.originalIndex - a.originalIndex;
    if (preference === "slim") return a.originalIndex - b.originalIndex;
    return a.originalIndex - b.originalIndex;
  });

  const best = candidateScores[0];
  const runnerUps = candidateScores.slice(1, 3);

  // High confidence is strictly reserved for verified, product-specific charts
  // Generic HTML extractions or unverified charts must NEVER receive high confidence
  const isVerifiedProduct =
    chart.provenance?.sourceType === "product" &&
    (chart.provenance?.isVerified ?? false) === true &&
    Boolean(chart.provenance?.verifiedAt) &&
    !chart.provenance?.isEstimate &&
    chart.provenance?.extractionMethod !== "fallback" &&
    chart.provenance?.extractionMethod !== "manual_entry";

  // 4. Check for No-Match threshold (all candidates too far)
  if (best.totalPenalty > 1.35) {
    const coverage = buildCoverage(category, profile, sizes, best.breakdowns, isGarmentMeasureChart);
    const comparisonTable = buildComparisonTable(category, profile, sizes, best.size, best.breakdowns, preference, isGarmentMeasureChart);
    return {
      status: "no_match",
      recommendedSize: undefined,
      alternatives: candidateScores.slice(0, 2).map((c) => ({
        size: c.size.label,
        tradeoff: `Closest candidate, but penalty score (${c.totalPenalty}) indicates significant dimensional mismatch.`,
        scoreDifference: c.totalPenalty,
      })),
      confidence: "low",
      confidenceExplanation: "User body measurements exceed or fall outside all available sizing ranges for this garment.",
      reasons: [
        `Your measurements fall outside all available sizing ranges for this garment. Closest candidate was ${best.size.label}.`,
      ],
      missingMeasurements: [],
      chartSource: chart.provenance?.sourceType || "unknown",
      isVerified: isVerifiedProduct,
      disclaimer,
      fitBreakdown: best.breakdowns,
      overallScore: best.totalPenalty,
      coverage,
      comparisonTable,
    };
  }

  // 5. Honest Confidence Band Derivation
  let confidence: "high" | "medium" | "low" = "high";
  const secondBest = runnerUps[0];
  const scoreDelta = secondBest ? secondBest.totalPenalty - best.totalPenalty : 1.0;

  if (!isVerifiedProduct) {
    confidence = "medium";
  }

  // Category-specific measurement coverage checks
  const evaluatedChest = best.breakdowns.some((b) => b.dimension === "chest");
  const evaluatedWaist = best.breakdowns.some((b) => b.dimension === "waist");
  const evaluatedHip = best.breakdowns.some((b) => b.dimension === "hip");
  const evaluatedInseam = best.breakdowns.some((b) => b.dimension === "inseam");
  const evaluatedOutseam = best.breakdowns.some((b) => b.dimension === "outseam");

  if ((category === "top" || category === "outerwear") && !evaluatedChest) {
    confidence = "low"; // Tops evaluated without chest coverage are low confidence
  } else if (category === "trousers" && !evaluatedWaist) {
    confidence = "low";
  } else if (category === "dress") {
    let dressDims = 0;
    if (evaluatedChest) dressDims++;
    if (evaluatedWaist) dressDims++;
    if (evaluatedHip) dressDims++;
    if (dressDims < 2) confidence = "low";
  }

  // Overall coverage and tie-breaking checks
  if (best.evaluatedDimensionsCount < 2) {
    confidence = "low";
  } else if (scoreDelta < 0.08) {
    confidence = "low"; // Close tie / ambiguous fit
  } else if (best.totalPenalty > 0.45) {
    if (confidence === "high") confidence = "medium";
    else confidence = "low";
  }

  // Trouser leg length evaluation check
  const chartHasInseam = isGarmentMeasureChart
    ? sizes.some((s) => s.garmentMeasures?.inseam)
    : sizes.some((s) => s.bodyRanges?.inseam);
  const chartHasOutseam = isGarmentMeasureChart
    ? sizes.some((s) => s.garmentMeasures?.outseam)
    : sizes.some((s) => s.bodyRanges?.outseam);

  const profileHasInseam = profile.inseamCm !== undefined && profile.inseamCm !== null && profile.inseamCm > 0;
  const profileHasOutseam = profile.outseamCm !== undefined && profile.outseamCm !== null && profile.outseamCm > 0;

  if (category === "trousers" && !evaluatedInseam && !evaluatedOutseam) {
    if (confidence === "high") {
      confidence = "medium";
    }
  }

  // 6. Formulate Structured Reasons
  const reasons: string[] = [];
  const idealDims = best.breakdowns.filter((b) => b.status === "ideal");
  const snugDims = best.breakdowns.filter((b) => b.status === "snug");
  const looseDims = best.breakdowns.filter((b) => b.status === "loose");

  if (idealDims.length > 0) {
    reasons.push(
      `Size ${best.size.label} provides an ideal fit across ${idealDims.map((d) => d.label.toLowerCase()).join(" and ")}.`
    );
  }
  if (snugDims.length > 0) {
    reasons.push(
      `Expect a closer/snug fit at ${snugDims.map((d) => d.label.toLowerCase()).join(", ")}.`
    );
  }
  if (looseDims.length > 0) {
    reasons.push(
      `Allows extra room/drape through ${looseDims.map((d) => d.label.toLowerCase()).join(", ")}.`
    );
  }

  // Garment measure ease transparency
  if (isGarmentMeasureChart) {
    reasons.push(
      `Evaluated against garment finished dimensions using ${category}-specific ease allowances.`
    );
  }

  // Trouser length transparency explanation
  if (category === "trousers") {
    if (!evaluatedInseam && !evaluatedOutseam) {
      if (!profileHasInseam && !profileHasOutseam) {
        reasons.push(
          "Neither Inseam nor Outseam was provided in your profile. Trouser recommendation is evaluated on waist and hip coordinates alone; verify trouser length before ordering."
        );
      } else if (profileHasInseam && !chartHasInseam && !chartHasOutseam) {
        reasons.push(
          "Your profile includes Inseam, but this retailer size chart does not publish inseam or outseam specifications."
        );
      } else if (profileHasOutseam && !chartHasInseam && !chartHasOutseam) {
        reasons.push(
          "Your profile includes Outseam, but this retailer size chart does not publish inseam or outseam specifications."
        );
      } else if (chartHasInseam && !profileHasInseam) {
        reasons.push(
          "Garment size chart specifies Inseam bounds, but Inseam measurement is unavailable in your profile."
        );
      } else if (chartHasOutseam && !profileHasOutseam) {
        reasons.push(
          "Garment size chart specifies Outseam bounds, but Outseam measurement is unavailable in your profile."
        );
      }
    } else if (evaluatedInseam && !evaluatedOutseam && chartHasOutseam && !profileHasOutseam) {
      reasons.push(
        "Garment specifies outseam bounds, but outseam is unavailable in your profile (matched on verified inseam)."
      );
    } else if (evaluatedOutseam && !evaluatedInseam && chartHasInseam && !profileHasInseam) {
      reasons.push(
        "Garment specifies inseam bounds, but inseam is unavailable in your profile (matched on verified outseam)."
      );
    }
  }

  if (preference !== "regular") {
    reasons.push(`Calibration adjusted for your ${preference} fit preference.`);
  }

  // 7. Formulate Alternatives with trade-offs
  const alternatives: AlternativeSize[] = runnerUps.map((alt) => {
    const diff = Math.round((alt.totalPenalty - best.totalPenalty) * 100) / 100;
    let tradeoff = "";

    const altSnug = alt.breakdowns.filter((b) => b.status === "snug");
    const altLoose = alt.breakdowns.filter((b) => b.status === "loose");

    if (altLoose.length > 0) {
      tradeoff = `Size ${alt.size.label} offers more room through ${altLoose.map((d) => d.label.toLowerCase()).join(" and ")}, but may feel looser.`;
    } else if (altSnug.length > 0) {
      tradeoff = `Size ${alt.size.label} provides a more tailored cut, but will be tighter at ${altSnug.map((d) => d.label.toLowerCase()).join(" and ")}.`;
    } else {
      tradeoff = `Size ${alt.size.label} is an alternative candidate within close margin.`;
    }

    return {
      size: alt.size.label,
      tradeoff,
      scoreDifference: diff,
    };
  });

  let confidenceExplanation = "";
  if (confidence === "high") {
    confidenceExplanation = "Product-specific verified size chart with complete category dimensions.";
  } else if (confidence === "medium") {
    confidenceExplanation = isVerifiedProduct
      ? "Evaluated against verified product dimensions with standard fit tolerance."
      : "Brand-level or manual chart estimation without verified product-level scope.";
  } else {
    confidenceExplanation = scoreDelta < 0.08
      ? "Borderline candidate fit: adjacent size has nearly identical compatibility."
      : "Sparse measurement coverage or elevated dimensional variance.";
  }

  const coverage = buildCoverage(category, profile, sizes, best.breakdowns, isGarmentMeasureChart);
  const comparisonTable = buildComparisonTable(category, profile, sizes, best.size, best.breakdowns, preference, isGarmentMeasureChart);

  return {
    status: confidence === "low" ? "low_confidence" : "recommended",
    recommendedSize: best.size.label,
    alternatives,
    confidence,
    confidenceExplanation,
    reasons,
    missingMeasurements: [],
    chartSource: chart.provenance?.sourceType || "verified_product_chart",
    isVerified: isVerifiedProduct,
    disclaimer,
    fitBreakdown: best.breakdowns,
    overallScore: best.totalPenalty,
    coverage,
    comparisonTable,
  };
}
