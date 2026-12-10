import { describe, it, expect } from "vitest";
import { buildComparisonTable, buildCoverage, matchSize } from "./matcher";
import { BodyProfile } from "./types";
import { SizeChartData } from "../retailers/types";

describe("Size Comparison & Recommendation Explanations (Phase 4)", () => {
  const mockProfile: BodyProfile = {
    heightCm: 180,
    chestCm: 100,
    waistCm: 84,
    hipCm: 98,
    shoulderCm: 45,
    inseamCm: 81,
    outseamCm: 105,
    fitPreference: "regular",
  };

  const garmentChart: SizeChartData = {
    type: "garment_measures",
    unit: "cm",
    category: "top",
    sizes: [
      {
        label: "S",
        garmentMeasures: { chest: 102, waist: 90, shoulder: 44 },
        garmentMeasureSemantics: { chest: "circumference", waist: "circumference", shoulder: "circumference" },
        source: "product_chart",
      },
      {
        label: "M",
        garmentMeasures: { chest: 108, waist: 96, shoulder: 46 },
        garmentMeasureSemantics: { chest: "circumference", waist: "circumference", shoulder: "circumference" },
        source: "product_chart",
      },
      {
        label: "L",
        garmentMeasures: { chest: 114, waist: 102, shoulder: 48 },
        garmentMeasureSemantics: { chest: "circumference", waist: "circumference", shoulder: "circumference" },
        source: "product_chart",
      },
    ],
    provenance: {
      sourceType: "product",
      isVerified: true,
      verifiedAt: "2026-04-01T12:00:00Z",
      isEstimate: false,
      extractionMethod: "html_table",
    },
  };

  it("builds a transparent comparison matrix showing body, garment spec, ease, and adjacent sizes", () => {
    const rec = matchSize(mockProfile, garmentChart);
    expect(rec.status).toBe("recommended");
    expect(rec.recommendedSize).toBe("M");
    expect(rec.comparisonTable).toBeDefined();

    const table = rec.comparisonTable!;
    expect(table.length).toBeGreaterThan(0);

    const chestRow = table.find((r) => r.dimension === "chest");
    expect(chestRow).toBeDefined();
    expect(chestRow!.userBodyCm).toBe(100);
    expect(chestRow!.recommendedGarmentMeasureCm).toBe(108);
    // Regular top chest target ease is +8.0 cm
    expect(chestRow!.appliedEaseCm).toBe(8);
    expect(chestRow!.deltaCm).toBe(0);
    expect(chestRow!.fitStatus).toBe("ideal");
    // Adjacent sizes
    expect(chestRow!.adjacentSmallerMeasureCm).toBe(102);
    expect(chestRow!.adjacentLargerMeasureCm).toBe(114);
  });

  it("handles flat_width semantics by recording doubling without altering raw units", () => {
    const flatWidthChart: SizeChartData = {
      type: "garment_measures",
      unit: "cm",
      category: "top",
      sizes: [
        {
          label: "M",
          garmentMeasures: { chest: 54, waist: 48 }, // Pit-to-pit flat width
          garmentMeasureSemantics: { chest: "flat_width", waist: "flat_width" },
          source: "product_chart",
        },
      ],
      provenance: {
        sourceType: "product",
        isVerified: true,
        verifiedAt: "2026-04-01T12:00:00Z",
        isEstimate: false,
        extractionMethod: "html_table",
      },
    };

    const rec = matchSize(mockProfile, flatWidthChart);
    const table = rec.comparisonTable!;
    const chestRow = table.find((r) => r.dimension === "chest");

    expect(chestRow).toBeDefined();
    expect(chestRow!.isDoubled).toBe(true);
    expect(chestRow!.semantics).toBe("flat_width");
    // 54cm flat width doubled = 108cm circumference
    expect(chestRow!.recommendedGarmentMeasureCm).toBe(108);
  });

  it("marks unavailable dimensions cleanly without fabricating default values", () => {
    const incompleteProfile: BodyProfile = {
      heightCm: 180,
      chestCm: 100,
      waistCm: 84,
      hipCm: null,
      shoulderCm: null,
      inseamCm: null,
      outseamCm: null,
      fitPreference: "regular",
    };

    const rec = matchSize(incompleteProfile, garmentChart);
    const table = rec.comparisonTable!;

    const shoulderRow = table.find((r) => r.dimension === "shoulder");
    expect(shoulderRow).toBeDefined();
    expect(shoulderRow!.userBodyCm).toBeNull();
    expect(shoulderRow!.fitStatus).toBe("unavailable");
    expect(shoulderRow!.fitInterpretation).toContain("unavailable in user profile");
  });

  it("builds measurement coverage metrics accurately", () => {
    const rec = matchSize(mockProfile, garmentChart);
    expect(rec.coverage).toBeDefined();
    expect(rec.coverage!.evaluatedDimensions).toContain("chest");
    expect(rec.coverage!.evaluatedDimensions).toContain("waist");
    expect(rec.coverage!.missingRequiredDimensions).toHaveLength(0);
  });

  it("reports qualitative confidence explanations honestly without percentage scores", () => {
    const rec = matchSize(mockProfile, garmentChart);
    expect(rec.confidence).toBe("high");
    expect(rec.confidenceExplanation).toContain("Product-specific verified size chart");
    expect((rec as any).confidenceScore).toBeUndefined(); // Zero fabricated percentages
  });
});

