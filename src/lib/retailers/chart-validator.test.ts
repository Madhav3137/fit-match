import { describe, it, expect } from "vitest";
import { validateAndNormalizeSizeChart } from "./chart-validator";
import { SizeChartData } from "./types";

describe("Size Chart Validation & Normalization (chart-validator.ts)", () => {
  it("normalizes inch dimensions to centimeters correctly", () => {
    const inchChart: SizeChartData = {
      type: "body_ranges",
      unit: "in",
      category: "top",
      sizes: [
        {
          label: "M",
          bodyRanges: {
            chest: { min: 38, max: 40 }, // ~96.5cm - 101.6cm
            waist: { min: 32, max: 34 }, // ~81.3cm - 86.4cm
          },
          source: "brand_chart",
        },
      ],
      provenance: {
        sourceType: "brand",
      },
    };

    const res = validateAndNormalizeSizeChart(inchChart);
    expect(res.isValid).toBe(true);
    expect(res.normalizedChart?.unit).toBe("cm");
    expect(res.normalizedChart?.originalUnit).toBe("in");

    const sizeM = res.normalizedChart?.sizes[0];
    expect(sizeM?.bodyRanges?.chest?.min).toBe(96.5);
    expect(sizeM?.bodyRanges?.chest?.max).toBe(101.6);
  });

  it("rejects reversed ranges where min exceeds max", () => {
    const reversedChart: SizeChartData = {
      type: "body_ranges",
      unit: "cm",
      category: "trousers",
      sizes: [
        {
          label: "32",
          bodyRanges: {
            waist: { min: 85, max: 80 },
          },
          source: "manual",
        },
      ],
      provenance: { sourceType: "manual" },
    };

    const res = validateAndNormalizeSizeChart(reversedChart);
    expect(res.isValid).toBe(false);
    expect(res.errors[0]).toContain("reversed bounds");
  });

  it("fails completely when a partial size row is invalid rather than silently discarding it", () => {
    const multiRowChart: SizeChartData = {
      type: "body_ranges",
      unit: "cm",
      category: "top",
      sizes: [
        {
          label: "S",
          bodyRanges: { chest: { min: 88, max: 94 }, waist: { min: 74, max: 80 } },
          source: "brand_chart",
        },
        {
          label: "M",
          bodyRanges: { chest: { min: 105, max: 95 } }, // Invalid reversed row
          source: "brand_chart",
        },
      ],
      provenance: { sourceType: "brand" },
    };

    const res = validateAndNormalizeSizeChart(multiRowChart);
    expect(res.isValid).toBe(false);
    expect(res.errors.some((e) => e.includes('Size "M"') && e.includes("reversed bounds"))).toBe(true);
    expect(res.normalizedChart).toBeUndefined();
  });

  it("rejects non-finite dimensions (NaN / Infinity)", () => {
    const nanChart: SizeChartData = {
      type: "body_ranges",
      unit: "cm",
      category: "top",
      sizes: [
        {
          label: "M",
          bodyRanges: { chest: { min: NaN, max: 100 } },
          source: "brand_chart",
        },
      ],
      provenance: { sourceType: "brand" },
    };

    const res = validateAndNormalizeSizeChart(nanChart);
    expect(res.isValid).toBe(false);
  });

  it("manual provenance charts must have isEstimate: true and NO verifiedAt timestamp", () => {
    const manualChart: SizeChartData = {
      type: "body_ranges",
      unit: "cm",
      category: "top",
      sizes: [
        {
          label: "L",
          bodyRanges: {
            chest: { min: 102, max: 108 },
            waist: { min: 88, max: 94 },
          },
          source: "manual",
        },
      ],
      provenance: {
        sourceType: "manual",
        verifiedAt: "2026-11-01T00:00:00Z", // Attempted fraudulent verification timestamp
        isEstimate: false,
      },
    };

    const res = validateAndNormalizeSizeChart(manualChart);
    expect(res.isValid).toBe(true);
    expect(res.normalizedChart?.provenance.sourceType).toBe("manual");
    expect(res.normalizedChart?.provenance.isEstimate).toBe(true);
    // Crucial: verifiedAt MUST be stripped/undefined for manual charts
    expect(res.normalizedChart?.provenance.verifiedAt).toBeUndefined();
  });

  it("validates finished garment dimensions according to semantics", () => {
    const garmentChart: SizeChartData = {
      type: "garment_measures",
      unit: "cm",
      category: "top",
      sizes: [
        {
          label: "M",
          garmentMeasures: { chest: 53, waist: 46 }, // Valid flat widths
          garmentMeasureSemantics: { chest: "flat_width", waist: "flat_width" },
          source: "product_chart",
        },
      ],
      provenance: {
        sourceType: "product",
      },
    };

    const res = validateAndNormalizeSizeChart(garmentChart);
    expect(res.isValid).toBe(true);
    // Explicit flat widths are doubled to circumference
    expect(res.normalizedChart?.sizes[0].garmentMeasures?.chest).toBe(106);
    expect(res.normalizedChart?.sizes[0].garmentMeasures?.waist).toBe(92);
  });
});
