import { describe, it, expect } from "vitest";
import {
  getEaseAllowance,
  normalizeGarmentMeasure,
  evaluateGarmentMeasure,
  TROUSER_LENGTH_ALLOWANCE,
} from "./ease";

describe("Garment Ease Allowance Model (05_SIZE_MATCHING_ENGINE.md)", () => {
  describe("getEaseAllowance", () => {
    it("provides category-specific target and range ease for tops", () => {
      const slimTop = getEaseAllowance("top", "chest", "slim");
      const regularTop = getEaseAllowance("top", "chest", "regular");
      const relaxedTop = getEaseAllowance("top", "chest", "relaxed");

      expect(slimTop).not.toBeNull();
      expect(regularTop).not.toBeNull();
      expect(relaxedTop).not.toBeNull();
      expect(slimTop!.targetEaseCm).toBe(5.0);
      expect(regularTop!.targetEaseCm).toBe(8.0);
      expect(relaxedTop!.targetEaseCm).toBe(15.0);
      expect(slimTop!.minEaseCm).toBeLessThan(regularTop!.minEaseCm);
    });

    it("requires greater chest ease for outerwear due to layering", () => {
      const topChest = getEaseAllowance("top", "chest", "regular")!;
      const outerChest = getEaseAllowance("outerwear", "chest", "regular")!;

      expect(outerChest.targetEaseCm).toBeGreaterThan(topChest.targetEaseCm);
      expect(outerChest.targetEaseCm).toBe(15.0);
    });

    it("provides tight, secure waistband ease for trousers", () => {
      const trouserWaist = getEaseAllowance("trousers", "waist", "regular")!;
      const topWaist = getEaseAllowance("top", "waist", "regular")!;

      expect(trouserWaist.targetEaseCm).toBe(2.5);
      expect(trouserWaist.maxEaseCm).toBeLessThan(topWaist.maxEaseCm);
    });

    it("returns null for unsupported categories or unmodeled dimensions (no fallback guessing)", () => {
      // 'other' category has no validated ease models
      expect(getEaseAllowance("other", "chest", "regular")).toBeNull();

      // Top category does not have leg length ease allowances
      expect(getEaseAllowance("top", "inseam", "regular")).toBeNull();
      expect(getEaseAllowance("top", "outseam", "regular")).toBeNull();
    });
  });

  describe("Trouser Length Separation", () => {
    it("separates trouser length allowances from circumference ease", () => {
      expect(TROUSER_LENGTH_ALLOWANCE.targetDeltaCm).toBe(0.0);
      expect(TROUSER_LENGTH_ALLOWANCE.minDeltaCm).toBe(-2.0);
      expect(TROUSER_LENGTH_ALLOWANCE.maxDeltaCm).toBe(2.0);

      const res = evaluateGarmentMeasure(80, 81, "inseam", "trousers", "regular");
      expect(res.supported).toBe(true);
      expect(res.status).toBe("ideal");
      expect(res.targetEaseCm).toBe(0);
    });

    it("does not allow non-trouser categories to evaluate trouser length", () => {
      const res = evaluateGarmentMeasure(80, 81, "inseam", "top", "regular");
      expect(res.supported).toBe(false);
      expect(res.explanation).toContain("No validated ease model exists");
    });
  });

  describe("normalizeGarmentMeasure (Explicit Semantics)", () => {
    it("explicit flat-width values are doubled to circumference", () => {
      const res = normalizeGarmentMeasure(53, "chest", "flat_width");
      expect(res.wasDoubled).toBe(true);
      expect(res.normalizedCm).toBe(106);
      expect(res.rawValue).toBe(53);
      expect(res.semantics).toBe("flat_width");
    });

    it("genuine circumference values are NOT doubled, even when <= 70", () => {
      // Waist circumference of 68cm for a petite adult: must NOT be doubled
      const res = normalizeGarmentMeasure(68, "waist", "circumference");
      expect(res.wasDoubled).toBe(false);
      expect(res.normalizedCm).toBe(68);
      expect(res.rawValue).toBe(68);
    });

    it("unknown measurement semantics are NOT silently doubled", () => {
      const res = normalizeGarmentMeasure(54, "chest", "unknown");
      expect(res.wasDoubled).toBe(false);
      expect(res.normalizedCm).toBe(54);
      expect(res.rawValue).toBe(54);
      expect(res.semantics).toBe("unknown");
    });

    it("does not double length dimensions even if flat_width is specified", () => {
      const res = normalizeGarmentMeasure(82, "inseam", "flat_width");
      expect(res.wasDoubled).toBe(false);
      expect(res.normalizedCm).toBe(82);
    });
  });

  describe("evaluateGarmentMeasure", () => {
    it("evaluates a garment with ideal ease as status 'ideal'", () => {
      const res = evaluateGarmentMeasure(100, 108, "chest", "top", "regular");
      expect(res.supported).toBe(true);
      expect(res.status).toBe("ideal");
      expect(res.actualEaseCm).toBe(8.0);
      expect(res.penalty).toBeLessThan(0.05);
      expect(res.explanation).toContain("matching regular fit criteria");
    });

    it("evaluates an excessively tight garment as status 'snug' with under-ease penalty", () => {
      const res = evaluateGarmentMeasure(100, 101, "chest", "top", "regular");
      expect(res.supported).toBe(true);
      expect(res.status).toBe("snug");
      expect(res.actualEaseCm).toBe(1.0);
      expect(res.penalty).toBeGreaterThan(0.3);
      expect(res.explanation).toContain("below minimum comfortable ease");
    });

    it("evaluates an oversized garment as status 'loose' with over-ease penalty", () => {
      const res = evaluateGarmentMeasure(100, 125, "chest", "top", "regular");
      expect(res.supported).toBe(true);
      expect(res.status).toBe("loose");
      expect(res.actualEaseCm).toBe(25.0);
      expect(res.penalty).toBeGreaterThan(0.5);
      expect(res.explanation).toContain("above maximum recommended ease");
    });

    it("returns supported: false when no validated ease model exists", () => {
      const res = evaluateGarmentMeasure(100, 108, "chest", "other", "regular");
      expect(res.supported).toBe(false);
      expect(res.explanation).toContain("No validated ease model exists");
    });
  });
});
