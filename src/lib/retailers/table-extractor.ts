import * as cheerio from "cheerio";
import {
  GarmentCategory,
  MeasurementSemantics,
  SizeChartData,
  SizeRow,
  ExtractedDimensionRecord,
} from "./types";
import { validateAndNormalizeSizeChart } from "./chart-validator";

const DIMENSION_PATTERNS: Record<string, RegExp> = {
  chest: /\b(chest|bust|pit[- ]?to[- ]?pit|p2p|across[- ]?chest|half[- ]?chest|1\/2[- ]?chest|torso)\b/i,
  waist: /\b(waist|natural[- ]?waist|waistline|half[- ]?waist|1\/2[- ]?waist)\b/i,
  hip: /\b(hip|hips|seat|pelvis|half[- ]?hip|1\/2[- ]?hip)\b/i,
  inseam: /\b(inseam|inner[- ]?leg|inside[- ]?leg|crotch[- ]?to[- ]?hem)\b/i,
  outseam: /\b(outseam|outer[- ]?leg|outside[- ]?leg|side[- ]?length|waist[- ]?to[- ]?hem)\b/i,
  shoulder: /\b(shoulder|shoulders|shoulder[- ]?width|across[- ]?shoulder)\b/i,
  length: /\b(length|body[- ]?length|back[- ]?length|total[- ]?length|garment[- ]?length)\b/i,
  height: /\b(height|stature)\b/i,
};

const NEGATIVE_TABLE_PATTERNS =
  /\b(shipping|delivery|courier|rates|postage|return|refund|exchange|care instructions?|washing|fabric composition|payment|checkout|cart|order summary|order total|shoe|shoes|footwear|ring|glove)\b/i;

const FLAT_WIDTH_PATTERNS = /\b(flat|pit[- ]?to[- ]?pit|p2p|across|half|1\/2|laid[- ]?flat|width)\b/i;
const CIRCUMFERENCE_PATTERNS = /\b(circumference|round|full|body|total)\b/i;

const SIZE_LABELS = [
  "XXXS", "XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL", "4XL", "5XL",
  "ONE SIZE", "OS",
];

function isSizeLabel(text: string): boolean {
  const clean = text.trim().toUpperCase();
  if (!clean) return false;
  if (SIZE_LABELS.includes(clean)) return true;
  // Numeric clothing sizes like 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 46, 48, 50
  if (/^(?:[2-5][0-9]|1[0-9])$/.test(clean)) return true;
  // Waist x Inseam sizes like 30x30, 32x32, 34x32
  if (/^[2-4][0-9]x[2-4][0-9]$/i.test(clean)) return true;
  // Dual sizes S/M, M/L, L/XL
  if (/^[XSMLE]{1,3}\/[XSMLE]{1,3}$/i.test(clean)) return true;
  return false;
}

function matchDimension(headerText: string): string | null {
  for (const [dim, regex] of Object.entries(DIMENSION_PATTERNS)) {
    if (regex.test(headerText)) {
      return dim;
    }
  }
  return null;
}

function detectSemantics(headerText: string, tableContext: string): MeasurementSemantics {
  const combined = `${headerText} ${tableContext}`.toLowerCase();
  if (FLAT_WIDTH_PATTERNS.test(combined)) {
    return "flat_width";
  }
  if (CIRCUMFERENCE_PATTERNS.test(combined)) {
    return "circumference";
  }
  return "unknown";
}

function detectUnit(text: string): "cm" | "in" | null {
  const lower = text.toLowerCase();
  if (/\b(?:cm|centimeter|centimetre|centimeters|centimetres)\b/.test(lower)) {
    return "cm";
  }
  if (/\b(?:in|inch|inches)\b/.test(lower) || /["″\u201D]/.test(text)) {
    return "in";
  }
  return null;
}

interface ParsedCellNumber {
  min?: number;
  max?: number;
  exact?: number;
  isRange: boolean;
  unit?: "cm" | "in";
}

function parseCellNumber(cellText: string): ParsedCellNumber | null {
  const text = cellText.trim();
  if (!text) return null;

  const unit = detectUnit(text) || undefined;

  // Clean fractions like 38 1/2 -> 38.5, 38 1/4 -> 38.25, 38 3/4 -> 38.75
  let normalized = text.replace(/(\d+)\s+1\/2/g, (_, int) => `${int}.5`);
  normalized = normalized.replace(/(\d+)\s+1\/4/g, (_, int) => `${int}.25`);
  normalized = normalized.replace(/(\d+)\s+3\/4/g, (_, int) => `${int}.75`);
  normalized = normalized.replace(/1\/2/g, "0.5");

  // Check for range with dash, to, or en-dash/em-dash: e.g. 38 - 40, 38-40, 38 to 40, 92–96
  const rangeMatch = normalized.match(
    /([0-9]+(?:\.[0-9]+)?)\s*(?:-|–|—|to)\s*([0-9]+(?:\.[0-9]+)?)/i
  );
  if (rangeMatch) {
    const val1 = parseFloat(rangeMatch[1]);
    const val2 = parseFloat(rangeMatch[2]);
    if (!isNaN(val1) && !isNaN(val2)) {
      return {
        min: Math.min(val1, val2),
        max: Math.max(val1, val2),
        isRange: true,
        unit,
      };
    }
  }

  // Single number
  const singleMatch = normalized.match(/([0-9]+(?:\.[0-9]+)?)/);
  if (singleMatch) {
    const val = parseFloat(singleMatch[1]);
    if (!isNaN(val)) {
      return {
        exact: val,
        isRange: false,
        unit,
      };
    }
  }

  return null;
}

interface MatrixCell {
  text: string;
  unit: "cm" | "in" | null;
}

/**
 * Normalizes an HTML table with colspan and rowspan into a regular 2D coordinate grid.
 */
function tableToMatrix($: cheerio.CheerioAPI, $table: cheerio.Cheerio<any>): MatrixCell[][] {
  const matrix: MatrixCell[][] = [];
  const rows = $table.find("tr").toArray();

  for (let r = 0; r < rows.length; r++) {
    if (!matrix[r]) matrix[r] = [];
    const cells = $(rows[r]).find("th, td").toArray();
    let colIndex = 0;

    for (const cell of cells) {
      // Find next unpopulated column slot in this row
      while (matrix[r][colIndex]) {
        colIndex++;
      }

      const $c = $(cell);
      const text = $c.text().trim();
      const colspan = parseInt($c.attr("colspan") || "1", 10) || 1;
      const rowspan = parseInt($c.attr("rowspan") || "1", 10) || 1;
      const unit = detectUnit(text);

      for (let rs = 0; rs < rowspan; rs++) {
        const targetRow = r + rs;
        if (!matrix[targetRow]) matrix[targetRow] = [];
        for (let cs = 0; cs < colspan; cs++) {
          matrix[targetRow][colIndex + cs] = { text, unit };
        }
      }
      colIndex += colspan;
    }
  }

  return matrix;
}

function isTableMatchingCategory(dimensions: string[], category: GarmentCategory): boolean {
  if (category === "top" || category === "outerwear") {
    return dimensions.some((d) => ["chest", "bust", "shoulder", "length", "height"].includes(d));
  }
  if (category === "trousers") {
    return dimensions.some((d) => ["waist", "hip", "inseam", "outseam"].includes(d));
  }
  if (category === "dress") {
    return dimensions.some((d) => ["chest", "bust", "waist", "hip", "length"].includes(d));
  }
  return dimensions.length > 0;
}

export interface ExtractedChartResult {
  chart: SizeChartData;
  confidence: number;
}

export class TableChartExtractor {
  /**
   * Attempts to extract a structured size chart from HTML tables in the provided markup.
   */
  static extractFromHtml(
    html: string,
    category: GarmentCategory,
    sourceUrl?: string
  ): SizeChartData | null {
    const $ = cheerio.load(html);
    const tables = $("table");

    if (tables.length === 0) {
      return null;
    }

    const candidates: ExtractedChartResult[] = [];

    tables.each((_, tableEl) => {
      const $table = $(tableEl);
      const tableText = $table.find("th, td, caption").map((_, el) => $(el).text().trim()).get().join(" ");

      // 1. Negative Filter: Reject shipping, care, or payment tables
      const captionText = $table.find("caption").text() || "";
      const classAndId = `${$table.attr("class") || ""} ${$table.attr("id") || ""}`;
      const prevHeadingsText = $table.prevAll("h1, h2, h3, h4, h5, h6, p").slice(0, 2).text() || "";
      const contextText = `${captionText} ${prevHeadingsText} ${classAndId}`;

      if (NEGATIVE_TABLE_PATTERNS.test(contextText)) {
        return;
      }

      // Check if table contains currency signs or rates indicative of pricing/shipping tables
      if (/\b(?:shipping|carrier|rate|delivery fee|flat rate)\b/i.test(tableText) && /[$€£¥]/.test(tableText)) {
        return;
      }

      // 2. Positive Dimension Filter
      const detectedDimensions: string[] = [];
      for (const [dim, regex] of Object.entries(DIMENSION_PATTERNS)) {
        if (regex.test(tableText)) {
          detectedDimensions.push(dim);
        }
      }

      if (detectedDimensions.length === 0) return;

      // Ensure table contains dimensions relevant to the garment category
      if (!isTableMatchingCategory(detectedDimensions, category)) {
        return;
      }

      // Detect table-wide unit from caption, headings, or table text
      let detectedUnit = detectUnit(contextText) || detectUnit(tableText) || "cm";

      // Normalize table into coordinate matrix handling colspan/rowspan
      const matrix = tableToMatrix($, $table);
      if (matrix.length < 2) return;

      // Try horizontal orientation first (sizes in rows, dimensions in columns)
      const horizontalChart = TableChartExtractor.parseHorizontalMatrix(
        matrix,
        category,
        detectedUnit,
        contextText,
        sourceUrl
      );
      if (horizontalChart) {
        candidates.push(horizontalChart);
      }

      // Try vertical / transposed orientation (dimensions in rows, sizes in columns)
      const verticalChart = TableChartExtractor.parseVerticalMatrix(
        matrix,
        category,
        detectedUnit,
        contextText,
        sourceUrl
      );
      if (verticalChart) {
        candidates.push(verticalChart);
      }
    });

    if (candidates.length === 0) {
      return null;
    }

    // Sort by confidence (higher count of size rows and dimensions)
    candidates.sort((a, b) => b.confidence - a.confidence);

    return candidates[0].chart;
  }

  /**
   * Parses horizontal table from coordinate matrix:
   * Header: | Size | Chest | Waist | Hip | Inseam | Outseam |
   * Rows:   | S    | 90-95 | 75-80 | ... |
   */
  private static parseHorizontalMatrix(
    matrix: MatrixCell[][],
    category: GarmentCategory,
    tableUnit: "cm" | "in",
    contextText: string,
    sourceUrl?: string
  ): ExtractedChartResult | null {
    if (matrix.length < 2) return null;

    // Scan the first 3 rows to identify dimension headers
    let headerRowIdx = -1;
    let colDimensions: (string | null)[] = [];
    let colSemantics: MeasurementSemantics[] = [];
    let colUnits: ("cm" | "in" | null)[] = [];
    let sizeColIdx = -1;

    for (let r = 0; r < Math.min(matrix.length, 3); r++) {
      const row = matrix[r];
      const dims: (string | null)[] = [];
      const sems: MeasurementSemantics[] = [];
      const units: ("cm" | "in" | null)[] = [];
      let foundDims = 0;
      let sIdx = -1;

      // Also check subheader row (r+1) if present to combine header tokens (e.g. Chest + CM)
      const subRow = r + 1 < matrix.length ? matrix[r + 1] : null;

      row.forEach((cell, idx) => {
        const subCellText = subRow && subRow[idx] ? subRow[idx].text : "";
        const combinedHeaderText = `${cell.text} ${subCellText}`.trim();

        const dim = matchDimension(combinedHeaderText);
        if (dim) {
          dims.push(dim);
          foundDims++;
        } else {
          dims.push(null);
        }

        sems.push(detectSemantics(combinedHeaderText, contextText));
        units.push(detectUnit(combinedHeaderText) || cell.unit || (subRow && subRow[idx]?.unit) || null);

        if (/\b(?:size|sizes|tag|label)\b/i.test(cell.text) || idx === 0) {
          if (sIdx === -1 && !dim) {
            sIdx = idx;
          }
        }
      });

      if (foundDims >= 1) {
        headerRowIdx = r;
        // If subRow was used for units/dimensions, data starts at r + 2, else r + 1
        const hasSubRowHeader = subRow && subRow.some((c) => detectUnit(c.text) !== null);
        if (hasSubRowHeader) headerRowIdx = r + 1;

        colDimensions = dims;
        colSemantics = sems;
        colUnits = units;
        sizeColIdx = sIdx !== -1 ? sIdx : 0;
        break;
      }
    }

    if (headerRowIdx === -1) return null;

    // Check for duplicate columns for the same dimension with different units (e.g. Chest (in) and Chest (cm))
    // We prioritize CM columns over INCH columns to avoid unnecessary unit conversion drift
    const chosenColForDim: Map<string, number> = new Map();
    colDimensions.forEach((dim, idx) => {
      if (!dim) return;
      const unit = colUnits[idx] || tableUnit;
      if (!chosenColForDim.has(dim)) {
        chosenColForDim.set(dim, idx);
      } else {
        const existingIdx = chosenColForDim.get(dim)!;
        const existingUnit = colUnits[existingIdx] || tableUnit;
        if (existingUnit === "in" && unit === "cm") {
          chosenColForDim.set(dim, idx); // prefer cm column
        }
      }
    });

    const sizeRows: SizeRow[] = [];
    const auditRecords: ExtractedDimensionRecord[] = [];
    let hasRanges = false;
    let tableOverallUnit: "cm" | "in" = "cm"; // standard target unit

    for (let r = headerRowIdx + 1; r < matrix.length; r++) {
      const row = matrix[r];
      if (!row || row.length < 2) continue;

      const sizeCell = row[sizeColIdx];
      const sizeCellText = sizeCell ? sizeCell.text : "";
      if (!sizeCellText || matchDimension(sizeCellText)) continue;

      const bodyRanges: NonNullable<SizeRow["bodyRanges"]> = {};
      const garmentMeasures: NonNullable<SizeRow["garmentMeasures"]> = {};
      const garmentMeasureSemantics: NonNullable<SizeRow["garmentMeasureSemantics"]> = {};

      row.forEach((cell, cIdx) => {
        if (cIdx === sizeColIdx) return;
        const dim = colDimensions[cIdx];
        if (!dim) return;

        // If duplicate column exists, only take the chosen one
        if (chosenColForDim.get(dim) !== cIdx) return;

        const cellUnit = cell.unit || colUnits[cIdx] || tableUnit;
        const parsed = parseCellNumber(cell.text);
        if (!parsed) return;

        const semantics = colSemantics[cIdx];
        const effectiveUnit = parsed.unit || cellUnit;
        const isInch = effectiveUnit === "in";

        if (parsed.isRange && parsed.min !== undefined && parsed.max !== undefined) {
          hasRanges = true;
          const minCm = isInch ? Math.round(parsed.min * 2.54 * 10) / 10 : parsed.min;
          const maxCm = isInch ? Math.round(parsed.max * 2.54 * 10) / 10 : parsed.max;
          (bodyRanges as any)[dim] = { min: minCm, max: maxCm };
          auditRecords.push({
            dimension: dim,
            sizeLabel: sizeCellText,
            rawMin: parsed.min,
            rawMax: parsed.max,
            rawUnit: effectiveUnit,
            normalizedMinCm: minCm,
            normalizedMaxCm: maxCm,
            semantics,
            wasDoubled: false,
            sourceLocation: `Row ${r}, Col ${cIdx}`,
          });
        } else if (parsed.exact !== undefined) {
          const exactCm = isInch ? Math.round(parsed.exact * 2.54 * 10) / 10 : parsed.exact;
          (garmentMeasures as any)[dim] = exactCm;
          (garmentMeasureSemantics as any)[dim] = semantics;
          (bodyRanges as any)[dim] = { min: exactCm, max: exactCm };
          auditRecords.push({
            dimension: dim,
            sizeLabel: sizeCellText,
            rawValue: parsed.exact,
            rawUnit: effectiveUnit,
            normalizedCm: exactCm,
            semantics,
            wasDoubled: false,
            sourceLocation: `Row ${r}, Col ${cIdx}`,
          });
        }
      });

      const hasAnyMeasure = Object.keys(bodyRanges).length > 0 || Object.keys(garmentMeasures).length > 0;
      if (hasAnyMeasure) {
        sizeRows.push({
          label: sizeCellText,
          bodyRanges: Object.keys(bodyRanges).length > 0 ? bodyRanges : undefined,
          garmentMeasures: Object.keys(garmentMeasures).length > 0 ? garmentMeasures : undefined,
          garmentMeasureSemantics: Object.keys(garmentMeasureSemantics).length > 0 ? garmentMeasureSemantics : undefined,
          source: "product_chart",
          sourceUrl,
        });
      }
    }

    if (sizeRows.length === 0) return null;

    // Table dimensions are normalized to cm with originalUnit tracking
    const hasAnyInchCol = auditRecords.some((a) => a.rawUnit === "in");
    tableOverallUnit = "cm";
    const originalUnit: "cm" | "in" = hasAnyInchCol ? "in" : "cm";

    const isGarment =
      auditRecords.some((a) => a.semantics === "flat_width") ||
      (!hasRanges &&
        /garment\s*(?:measurement|spec|dimension)|finished\s*(?:measurement|garment)|laid\s*flat|\bflat\b/i.test(
          contextText
        ));
    const chartType: "body_ranges" | "garment_measures" = isGarment ? "garment_measures" : "body_ranges";

    const candidateChart: SizeChartData = {
      type: chartType,
      unit: "cm",
      originalUnit,
      category,
      sizes: sizeRows,
      extractionAudit: auditRecords,
      provenance: {
        sourceType: "product",
        sourceUrl,
        verifiedAt: new Date().toISOString(),
        isVerified: false, // Default false until adapter confirms product-scope verification
        isEstimate: false,
        extractionMethod: "html_table",
      },
    };

    const validated = validateAndNormalizeSizeChart(candidateChart);
    if (!validated.isValid || !validated.normalizedChart) {
      return null;
    }

    const confidence = sizeRows.length * 10 + auditRecords.length * 2;
    return {
      chart: validated.normalizedChart,
      confidence,
    };
  }

  /**
   * Parses vertical / transposed table from coordinate matrix:
   * Header: | Dimension | XS | S | M | L | XL |
   * Rows:   | Chest     | 88 | 92| 96|100|104 |
   *         | Waist     | 72 | 76| 80| 84| 88  |
   */
  private static parseVerticalMatrix(
    matrix: MatrixCell[][],
    category: GarmentCategory,
    tableUnit: "cm" | "in",
    contextText: string,
    sourceUrl?: string
  ): ExtractedChartResult | null {
    if (matrix.length < 2) return null;

    // Scan first 3 rows to identify columns representing size labels
    let headerRowIdx = -1;
    let sizeCols: { colIdx: number; label: string }[] = [];

    for (let r = 0; r < Math.min(matrix.length, 3); r++) {
      const row = matrix[r];
      const detectedSizes: { colIdx: number; label: string }[] = [];

      row.forEach((cell, idx) => {
        if (isSizeLabel(cell.text)) {
          detectedSizes.push({ colIdx: idx, label: cell.text.trim().toUpperCase() });
        }
      });

      if (detectedSizes.length >= 2) {
        headerRowIdx = r;
        sizeCols = detectedSizes;
        break;
      }
    }

    if (headerRowIdx === -1 || sizeCols.length === 0) return null;

    const sizeRowMap: Map<string, SizeRow> = new Map();
    for (const sc of sizeCols) {
      sizeRowMap.set(sc.label, {
        label: sc.label,
        bodyRanges: {},
        garmentMeasures: {},
        garmentMeasureSemantics: {},
        source: "product_chart",
        sourceUrl,
      });
    }

    const auditRecords: ExtractedDimensionRecord[] = [];
    let hasRanges = false;
    let explicitUnit = tableUnit;

    for (let r = headerRowIdx + 1; r < matrix.length; r++) {
      const row = matrix[r];
      if (!row || row.length < 2) continue;

      const firstCellText = row[0].text;
      const dim = matchDimension(firstCellText);
      if (!dim) continue;

      const rowUnit = row[0].unit || detectUnit(firstCellText) || tableUnit;
      const semantics = detectSemantics(firstCellText, contextText);

      sizeCols.forEach(({ colIdx, label }) => {
        if (colIdx >= row.length) return;
        const cell = row[colIdx];
        const parsed = parseCellNumber(cell.text);
        if (!parsed) return;

        const effectiveUnit = parsed.unit || rowUnit;
        if (effectiveUnit === "in") explicitUnit = "in";
        const isInch = effectiveUnit === "in";

        const sRow = sizeRowMap.get(label);
        if (!sRow) return;

        if (parsed.isRange && parsed.min !== undefined && parsed.max !== undefined) {
          hasRanges = true;
          const minCm = isInch ? Math.round(parsed.min * 2.54 * 10) / 10 : parsed.min;
          const maxCm = isInch ? Math.round(parsed.max * 2.54 * 10) / 10 : parsed.max;
          (sRow.bodyRanges as any)[dim] = { min: minCm, max: maxCm };
          auditRecords.push({
            dimension: dim,
            sizeLabel: label,
            rawMin: parsed.min,
            rawMax: parsed.max,
            rawUnit: effectiveUnit,
            normalizedMinCm: minCm,
            normalizedMaxCm: maxCm,
            semantics,
            wasDoubled: false,
            sourceLocation: `Row ${r}, Col ${colIdx}`,
          });
        } else if (parsed.exact !== undefined) {
          const exactCm = isInch ? Math.round(parsed.exact * 2.54 * 10) / 10 : parsed.exact;
          (sRow.garmentMeasures as any)[dim] = exactCm;
          (sRow.garmentMeasureSemantics as any)[dim] = semantics;
          (sRow.bodyRanges as any)[dim] = { min: exactCm, max: exactCm };
          auditRecords.push({
            dimension: dim,
            sizeLabel: label,
            rawValue: parsed.exact,
            rawUnit: effectiveUnit,
            normalizedCm: exactCm,
            semantics,
            wasDoubled: false,
            sourceLocation: `Row ${r}, Col ${colIdx}`,
          });
        }
      });
    }

    const sizeRows = Array.from(sizeRowMap.values()).filter(
      (r) => Object.keys(r.bodyRanges || {}).length > 0 || Object.keys(r.garmentMeasures || {}).length > 0
    );

    if (sizeRows.length === 0) return null;

    const isGarment =
      auditRecords.some((a) => a.semantics === "flat_width") ||
      (!hasRanges &&
        /garment\s*(?:measurement|spec|dimension)|finished\s*(?:measurement|garment)|laid\s*flat|\bflat\b/i.test(
          contextText
        ));
    const chartType: "body_ranges" | "garment_measures" = isGarment ? "garment_measures" : "body_ranges";

    const candidateChart: SizeChartData = {
      type: chartType,
      unit: "cm",
      originalUnit: explicitUnit,
      category,
      sizes: sizeRows,
      extractionAudit: auditRecords,
      provenance: {
        sourceType: "product",
        sourceUrl,
        verifiedAt: new Date().toISOString(),
        isVerified: false,
        isEstimate: false,
        extractionMethod: "html_table",
      },
    };

    const validated = validateAndNormalizeSizeChart(candidateChart);
    if (!validated.isValid || !validated.normalizedChart) {
      return null;
    }

    const confidence = sizeRows.length * 10 + auditRecords.length * 2;
    return {
      chart: validated.normalizedChart,
      confidence,
    };
  }
}
