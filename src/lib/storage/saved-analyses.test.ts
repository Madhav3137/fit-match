import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  getSavedAnalyses,
  getSavedAnalysisById,
  saveAnalysisRecord,
  removeSavedAnalysis,
  isAnalysisSaved,
  isHistoricalAnalysis,
  SavedProductRecord,
} from "./saved-analyses-storage";

describe("Saved Analyses Storage & History (Phase 4)", () => {
  let store: Record<string, string> = {};

  beforeEach(() => {
    store = {};
    const mockLocalStorage = {
      getItem: (key: string) => store[key] || null,
      setItem: (key: string, value: string) => {
        store[key] = value;
      },
      removeItem: (key: string) => {
        delete store[key];
      },
      clear: () => {
        store = {};
      },
    };
    vi.stubGlobal("localStorage", mockLocalStorage);
    vi.stubGlobal("window", { localStorage: mockLocalStorage });
  });

  const sampleRecord: SavedProductRecord = {
    analysisId: "anlz_test_123",
    url: "https://demo-boutique.com/products/oxford-shirt",
    variantId: "var_m",
    product: {
      status: "success",
      retailer: "Demo Boutique",
      domain: "demo-boutique.com",
      title: "Classic Oxford Shirt",
      brand: "Demo Boutique",
      category: "top",
      evidence: [],
      warnings: [],
    },
    chart: {
      status: "found",
      sourceType: "product",
      warnings: [],
    },
    recommendation: {
      status: "recommended",
      recommendedSize: "M",
      alternatives: [],
      confidence: "high",
      reasons: ["Optimal fit across chest and waist."],
      missingMeasurements: [],
      chartSource: "product",
      disclaimer: "FITMATCH guidance",
      fitBreakdown: [],
    },
    savedAt: "2026-04-01T10:00:00.000Z",
    profileUpdatedAtSnapshot: "2026-04-01T09:00:00.000Z",
  };

  it("saves, retrieves, and checks existence of an analysis record", () => {
    expect(isAnalysisSaved("anlz_test_123")).toBe(false);

    saveAnalysisRecord(sampleRecord);

    expect(isAnalysisSaved("anlz_test_123")).toBe(true);
    const retrieved = getSavedAnalysisById("anlz_test_123");
    expect(retrieved).not.toBeNull();
    expect(retrieved?.product.title).toBe("Classic Oxford Shirt");
    expect(retrieved?.recommendation.recommendedSize).toBe("M");
  });

  it("removes a saved analysis cleanly by ID", () => {
    saveAnalysisRecord(sampleRecord);
    expect(isAnalysisSaved("anlz_test_123")).toBe(true);

    removeSavedAnalysis("anlz_test_123");
    expect(isAnalysisSaved("anlz_test_123")).toBe(false);
    expect(getSavedAnalysisById("anlz_test_123")).toBeNull();
  });

  it("detects when an analysis is historical due to subsequent profile updates", () => {
    // Profile updated AFTER the analysis was saved
    const newerProfileUpdatedAt = "2026-04-02T15:00:00.000Z";
    expect(isHistoricalAnalysis(sampleRecord, newerProfileUpdatedAt)).toBe(true);

    // Profile was NOT updated after the analysis
    const olderProfileUpdatedAt = "2026-03-31T08:00:00.000Z";
    expect(isHistoricalAnalysis(sampleRecord, olderProfileUpdatedAt)).toBe(false);
  });

  it("handles storage corruption gracefully without throwing", () => {
    localStorage.setItem("fitmatch_saved_analyses_v1", "INVALID_JSON_CORRUPTED");
    expect(getSavedAnalyses()).toEqual([]);
  });
});
