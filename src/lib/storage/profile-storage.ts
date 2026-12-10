import { MeasurementProfileData } from "../validation/profile-schema";
import { GarmentCategory } from "../retailers/types";

const STORAGE_KEY = "fitmatch_universal_profile_v1";

/**
 * Retrieves the local profile from localStorage if available in browser context.
 */
export function getStoredProfile(): MeasurementProfileData | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as MeasurementProfileData;
  } catch (err) {
    console.error("Failed to parse stored profile", err);
    return null;
  }
}

/**
 * Saves profile to localStorage with timestamp.
 */
export function saveStoredProfile(profile: MeasurementProfileData): void {
  if (typeof window === "undefined") return;
  try {
    const enriched = {
      ...profile,
      id: profile.id || `prof_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(enriched));
  } catch (err) {
    console.error("Failed to save profile to localStorage", err);
  }
}

/**
 * Updates existing stored profile partially without losing unrelated attributes.
 */
export function updateStoredProfile(partial: Partial<MeasurementProfileData>): MeasurementProfileData | null {
  if (typeof window === "undefined") return null;
  try {
    const existing = getStoredProfile();
    if (!existing) {
      if (partial.heightCm && partial.chestCm && partial.waistCm) {
        const fresh = {
          ...partial,
          id: `prof_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          updatedAt: new Date().toISOString(),
        } as MeasurementProfileData;
        saveStoredProfile(fresh);
        return fresh;
      }
      return null;
    }

    const merged: MeasurementProfileData = {
      ...existing,
      ...partial,
      updatedAt: new Date().toISOString(),
    };
    saveStoredProfile(merged);
    return merged;
  } catch (err) {
    console.error("Failed to update profile", err);
    return null;
  }
}

/**
 * Category-specific measurement requirements helper.
 */
export interface CategoryRequirementInfo {
  required: ("height" | "chest" | "waist" | "hip" | "shoulder" | "inseam" | "outseam")[];
  recommended: ("height" | "chest" | "waist" | "hip" | "shoulder" | "inseam" | "outseam")[];
  missingRequired: string[];
  missingRecommended: string[];
  isComplete: boolean;
}

export function checkProfileCompleteness(
  profile: MeasurementProfileData | null,
  category: GarmentCategory
): CategoryRequirementInfo {
  if (!profile) {
    return {
      required: ["height", "chest", "waist"],
      recommended: ["hip", "shoulder", "inseam", "outseam"],
      missingRequired: ["height", "chest", "waist"],
      missingRecommended: ["hip", "shoulder", "inseam", "outseam"],
      isComplete: false,
    };
  }

  let required: ("height" | "chest" | "waist" | "hip" | "shoulder" | "inseam" | "outseam")[] = [];
  let recommended: ("height" | "chest" | "waist" | "hip" | "shoulder" | "inseam" | "outseam")[] = [];

  switch (category) {
    case "top":
    case "outerwear":
      required = ["chest", "waist"];
      recommended = ["shoulder", "height"];
      break;
    case "trousers":
      required = ["waist"];
      recommended = ["hip", "inseam", "outseam"];
      break;
    case "dress":
      required = ["chest", "waist", "hip"];
      recommended = ["height"];
      break;
    case "other":
    default:
      required = ["chest", "waist"];
      recommended = ["hip", "height"];
      break;
  }

  const isPresent = (dim: string): boolean => {
    switch (dim) {
      case "height": return typeof profile.heightCm === "number" && profile.heightCm > 0;
      case "chest": return typeof profile.chestCm === "number" && profile.chestCm > 0;
      case "waist": return typeof profile.waistCm === "number" && profile.waistCm > 0;
      case "hip": return typeof profile.hipCm === "number" && profile.hipCm > 0;
      case "shoulder": return typeof profile.shoulderCm === "number" && profile.shoulderCm > 0;
      case "inseam": return typeof profile.inseamCm === "number" && profile.inseamCm > 0;
      case "outseam": return typeof profile.outseamCm === "number" && profile.outseamCm > 0;
      default: return false;
    }
  };

  const missingRequired = required.filter((d) => !isPresent(d));
  const missingRecommended = recommended.filter((d) => !isPresent(d));

  return {
    required,
    recommended,
    missingRequired,
    missingRecommended,
    isComplete: missingRequired.length === 0,
  };
}

/**
 * Removes stored profile from localStorage.
 */
export function deleteStoredProfile(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (err) {
    console.error("Failed to remove profile from localStorage", err);
  }
}

