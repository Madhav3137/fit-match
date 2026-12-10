import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  saveStoredProfile,
  getStoredProfile,
  updateStoredProfile,
  checkProfileCompleteness,
} from "./profile-storage";
import { MeasurementProfileData } from "../validation/profile-schema";

describe("Profile Editing & Completeness Check (Phase 4)", () => {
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

  const baseProfile: MeasurementProfileData = {
    id: "prof_initial_001",
    unit: "cm",
    heightCm: 180,
    chestCm: 102,
    waistCm: 84,
    hipCm: 98,
    shoulderCm: 45,
    inseamCm: 81,
    outseamCm: 105,
    fitPreference: "regular",
    consentToStore: true,
  };

  it("updates individual measurements without losing unrelated profile attributes", () => {
    saveStoredProfile(baseProfile);

    // Update only waist
    const updated = updateStoredProfile({ waistCm: 86 });
    expect(updated).not.toBeNull();
    expect(updated?.waistCm).toBe(86);
    // Unrelated dimensions must remain intact
    expect(updated?.heightCm).toBe(180);
    expect(updated?.chestCm).toBe(102);
    expect(updated?.hipCm).toBe(98);
    expect(updated?.id).toBe("prof_initial_001");
    expect(updated?.fitPreference).toBe("regular");

    const reloaded = getStoredProfile();
    expect(reloaded?.waistCm).toBe(86);
    expect(reloaded?.chestCm).toBe(102);
  });

  it("evaluates category measurement requirements for tops and outerwear accurately", () => {
    const completeness = checkProfileCompleteness(baseProfile, "top");
    expect(completeness.isComplete).toBe(true);
    expect(completeness.missingRequired).toHaveLength(0);

    const missingChest = {
      ...baseProfile,
      chestCm: null as any,
    };
    const incomplete = checkProfileCompleteness(missingChest, "top");
    expect(incomplete.isComplete).toBe(false);
    expect(incomplete.missingRequired).toContain("chest");
  });

  it("evaluates category measurement requirements for trousers accurately", () => {
    const completeness = checkProfileCompleteness(baseProfile, "trousers");
    expect(completeness.isComplete).toBe(true);

    const noLegs: MeasurementProfileData = {
      ...baseProfile,
      inseamCm: null,
      outseamCm: null,
    };
    const checkNoLegs = checkProfileCompleteness(noLegs, "trousers");
    // Waist is present, so required is complete, but recommended leg dimensions are flagged
    expect(checkNoLegs.isComplete).toBe(true);
    expect(checkNoLegs.missingRecommended).toContain("inseam");
    expect(checkNoLegs.missingRecommended).toContain("outseam");
  });

  it("returns incomplete when profile is null", () => {
    const completeness = checkProfileCompleteness(null, "top");
    expect(completeness.isComplete).toBe(false);
    expect(completeness.missingRequired).toContain("height");
    expect(completeness.missingRequired).toContain("chest");
    expect(completeness.missingRequired).toContain("waist");
  });
});
