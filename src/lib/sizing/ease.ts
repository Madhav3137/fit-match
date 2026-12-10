import { GarmentCategory, MeasurementSemantics } from "../retailers/types";
import { DimensionKey, DIMENSION_SCALES, DIMENSION_LABELS } from "./weights";
import { FitPreference } from "./types";

export interface EaseAllowance {
  targetEaseCm: number;
  minEaseCm: number;
  maxEaseCm: number;
}

export interface TrouserLengthAllowance {
  targetDeltaCm: number;
  minDeltaCm: number;
  maxDeltaCm: number;
}

/**
 * Validated ease models for apparel circumferences.
 * Only categories and dimensions with researched fit ease are defined.
 * Unspecified combinations return null (no arbitrary guessing).
 */
export const VALIDATED_CIRCUMFERENCE_EASE_MODELS: Record<
  "top" | "outerwear" | "trousers" | "dress",
  Record<FitPreference, Partial<Record<DimensionKey, EaseAllowance>>>
> = {
  top: {
    slim: {
      chest: { targetEaseCm: 5.0, minEaseCm: 3.0, maxEaseCm: 7.0 },
      waist: { targetEaseCm: 4.0, minEaseCm: 2.0, maxEaseCm: 7.0 },
      shoulder: { targetEaseCm: 0.5, minEaseCm: -0.5, maxEaseCm: 1.5 },
    },
    regular: {
      chest: { targetEaseCm: 8.0, minEaseCm: 5.0, maxEaseCm: 12.0 },
      waist: { targetEaseCm: 7.0, minEaseCm: 4.0, maxEaseCm: 11.0 },
      shoulder: { targetEaseCm: 1.5, minEaseCm: 0.0, maxEaseCm: 3.0 },
    },
    relaxed: {
      chest: { targetEaseCm: 15.0, minEaseCm: 11.0, maxEaseCm: 20.0 },
      waist: { targetEaseCm: 13.0, minEaseCm: 8.0, maxEaseCm: 18.0 },
      shoulder: { targetEaseCm: 3.5, minEaseCm: 1.5, maxEaseCm: 5.5 },
    },
  },
  outerwear: {
    slim: {
      chest: { targetEaseCm: 10.0, minEaseCm: 7.0, maxEaseCm: 14.0 },
      waist: { targetEaseCm: 9.0, minEaseCm: 6.0, maxEaseCm: 13.0 },
      shoulder: { targetEaseCm: 2.0, minEaseCm: 0.5, maxEaseCm: 3.5 },
    },
    regular: {
      chest: { targetEaseCm: 15.0, minEaseCm: 11.0, maxEaseCm: 20.0 },
      waist: { targetEaseCm: 14.0, minEaseCm: 10.0, maxEaseCm: 19.0 },
      shoulder: { targetEaseCm: 3.5, minEaseCm: 1.5, maxEaseCm: 5.5 },
    },
    relaxed: {
      chest: { targetEaseCm: 22.0, minEaseCm: 16.0, maxEaseCm: 28.0 },
      waist: { targetEaseCm: 20.0, minEaseCm: 15.0, maxEaseCm: 26.0 },
      shoulder: { targetEaseCm: 5.0, minEaseCm: 3.0, maxEaseCm: 7.5 },
    },
  },
  trousers: {
    slim: {
      waist: { targetEaseCm: 1.0, minEaseCm: 0.0, maxEaseCm: 2.5 },
      hip: { targetEaseCm: 3.5, minEaseCm: 2.0, maxEaseCm: 5.5 },
    },
    regular: {
      waist: { targetEaseCm: 2.5, minEaseCm: 1.0, maxEaseCm: 4.5 },
      hip: { targetEaseCm: 6.5, minEaseCm: 4.0, maxEaseCm: 9.5 },
    },
    relaxed: {
      waist: { targetEaseCm: 5.0, minEaseCm: 3.0, maxEaseCm: 7.5 },
      hip: { targetEaseCm: 11.0, minEaseCm: 7.5, maxEaseCm: 15.0 },
    },
  },
  dress: {
    slim: {
      chest: { targetEaseCm: 3.5, minEaseCm: 1.5, maxEaseCm: 5.5 },
      waist: { targetEaseCm: 2.5, minEaseCm: 0.5, maxEaseCm: 4.5 },
      hip: { targetEaseCm: 4.0, minEaseCm: 2.0, maxEaseCm: 6.5 },
    },
    regular: {
      chest: { targetEaseCm: 7.0, minEaseCm: 4.0, maxEaseCm: 10.0 },
      waist: { targetEaseCm: 5.5, minEaseCm: 3.0, maxEaseCm: 8.0 },
      hip: { targetEaseCm: 8.0, minEaseCm: 5.0, maxEaseCm: 11.5 },
    },
    relaxed: {
      chest: { targetEaseCm: 12.0, minEaseCm: 8.0, maxEaseCm: 16.0 },
      waist: { targetEaseCm: 10.0, minEaseCm: 6.5, maxEaseCm: 14.0 },
      hip: { targetEaseCm: 14.0, minEaseCm: 9.5, maxEaseCm: 19.0 },
    },
  },
};

/**
 * Separate length allowance specific to trousers (inseam/outseam).
 * Target is direct match (0.0cm delta) with standard hem/break tolerance [-2.0, +2.0] cm.
 * This is never inherited by tops, outerwear, or dresses.
 */
export const TROUSER_LENGTH_ALLOWANCE: TrouserLengthAllowance = {
  targetDeltaCm: 0.0,
  minDeltaCm: -2.0,
  maxDeltaCm: 2.0,
};

/**
 * Returns the dimensional ease allowance for category, dimension, and fit preference.
 * Returns null if no validated model exists for the combination.
 */
export function getEaseAllowance(
  category: GarmentCategory,
  dimension: DimensionKey,
  fitPreference: FitPreference = "regular"
): EaseAllowance | null {
  if (category !== "top" && category !== "outerwear" && category !== "trousers" && category !== "dress") {
    return null;
  }

  const catModel = VALIDATED_CIRCUMFERENCE_EASE_MODELS[category];
  const prefModel = catModel[fitPreference] || catModel.regular;
  const allowance = prefModel[dimension];

  return allowance ?? null;
}

/**
 * Normalizes garment measurement based on explicit semantics.
 * ONLY doubles if semantics is explicitly 'flat_width'.
 * Preserves raw value, normalized value, semantics, and doubling audit flag.
 * Unknown or circumference semantics are never silently doubled.
 */
export function normalizeGarmentMeasure(
  rawVal: number,
  dimension: DimensionKey,
  semantics: MeasurementSemantics = "unknown"
): {
  rawValue: number;
  normalizedCm: number;
  semantics: MeasurementSemantics;
  wasDoubled: boolean;
} {
  if (semantics === "flat_width") {
    if (dimension === "chest" || dimension === "waist" || dimension === "hip") {
      return {
        rawValue: rawVal,
        normalizedCm: Math.round(rawVal * 2 * 10) / 10,
        semantics: "flat_width",
        wasDoubled: true,
      };
    }
  }

  return {
    rawValue: rawVal,
    normalizedCm: rawVal,
    semantics,
    wasDoubled: false,
  };
}

export interface GarmentMeasureEvaluation {
  supported: boolean;
  penalty: number;
  deltaCm: number;
  actualEaseCm: number;
  targetEaseCm: number;
  status: "ideal" | "snug" | "loose";
  explanation: string;
}

const MAX_PENALTY_CAP = 3.0;

/**
 * Evaluates a garment measurement against a user's body measurement.
 * Handles circumference ease and trouser length separately.
 * Returns supported: false when no validated model exists.
 */
export function evaluateGarmentMeasure(
  userVal: number,
  garmentVal: number,
  dimension: DimensionKey,
  category: GarmentCategory,
  fitPreference: FitPreference = "regular"
): GarmentMeasureEvaluation {
  const scale = DIMENSION_SCALES[dimension] || 6.0;
  const dimLabel = DIMENSION_LABELS[dimension].toLowerCase();

  // 1. Separate Trouser Length Evaluation
  if (category === "trousers" && (dimension === "inseam" || dimension === "outseam")) {
    const delta = garmentVal - userVal;
    const deltaCm = Math.round(delta * 10) / 10;
    const { minDeltaCm, maxDeltaCm, targetDeltaCm } = TROUSER_LENGTH_ALLOWANCE;

    let penalty = 0;
    let status: "ideal" | "snug" | "loose" = "ideal";
    let explanation = "";

    if (delta >= minDeltaCm && delta <= maxDeltaCm) {
      status = "ideal";
      penalty = Math.abs(delta - targetDeltaCm) / (scale * 3);
      explanation = `Garment ${dimLabel} (${garmentVal}cm) matches your ${userVal}cm body ${dimLabel} within standard break tolerance (delta: ${deltaCm > 0 ? "+" : ""}${deltaCm}cm).`;
    } else if (delta < minDeltaCm) {
      status = "snug"; // too short
      const under = minDeltaCm - delta;
      penalty = Math.min(MAX_PENALTY_CAP, under / scale);
      explanation = `Garment ${dimLabel} (${garmentVal}cm) is ${Math.abs(deltaCm)}cm shorter than your ${userVal}cm body ${dimLabel}.`;
    } else {
      status = "loose"; // too long
      const over = delta - maxDeltaCm;
      penalty = Math.min(MAX_PENALTY_CAP, over / scale);
      explanation = `Garment ${dimLabel} (${garmentVal}cm) is ${deltaCm}cm longer than your ${userVal}cm body ${dimLabel} (may require hemming).`;
    }

    return {
      supported: true,
      penalty: Math.round(penalty * 1000) / 1000,
      deltaCm,
      actualEaseCm: deltaCm,
      targetEaseCm: 0,
      status,
      explanation,
    };
  }

  // 2. Circumference Ease Evaluation
  const allowance = getEaseAllowance(category, dimension, fitPreference);
  if (!allowance) {
    return {
      supported: false,
      penalty: 0,
      deltaCm: 0,
      actualEaseCm: 0,
      targetEaseCm: 0,
      status: "ideal",
      explanation: `No validated ease model exists for ${category} on ${dimLabel}.`,
    };
  }

  // Actual ease provided by the garment over the body
  const actualEase = garmentVal - userVal;
  const actualEaseCm = Math.round(actualEase * 10) / 10;
  const targetEaseCm = allowance.targetEaseCm;

  let penalty = 0;
  let status: "ideal" | "snug" | "loose" = "ideal";
  let deltaCm = 0;
  let explanation = "";

  if (actualEase >= allowance.minEaseCm && actualEase <= allowance.maxEaseCm) {
    status = "ideal";
    const easeDiff = Math.abs(actualEase - targetEaseCm);
    penalty = Math.min(0.15, easeDiff / (scale * 3));
    deltaCm = Math.round((actualEase - targetEaseCm) * 10) / 10;
    explanation = `Garment ${dimLabel} (${garmentVal}cm) provides ${actualEaseCm}cm ease over your ${userVal}cm body, matching ${fitPreference} fit criteria (ideal target: +${targetEaseCm}cm).`;
  } else if (actualEase < allowance.minEaseCm) {
    status = "snug";
    const underEase = allowance.minEaseCm - actualEase;
    penalty = Math.min(MAX_PENALTY_CAP, underEase / scale);
    deltaCm = Math.round((actualEase - allowance.minEaseCm) * 10) / 10;
    explanation = `Garment ${dimLabel} (${garmentVal}cm) provides only ${actualEaseCm}cm ease over your ${userVal}cm body (${Math.abs(deltaCm)}cm below minimum comfortable ease of +${allowance.minEaseCm}cm).`;
  } else {
    status = "loose";
    const overEase = actualEase - allowance.maxEaseCm;
    penalty = Math.min(MAX_PENALTY_CAP, overEase / scale);
    deltaCm = Math.round(overEase * 10) / 10;
    explanation = `Garment ${dimLabel} (${garmentVal}cm) provides ${actualEaseCm}cm ease over your ${userVal}cm body (${deltaCm}cm above maximum recommended ease of +${allowance.maxEaseCm}cm).`;
  }

  // Preference-specific calibration adjustments
  if (fitPreference === "slim") {
    if (status === "snug") penalty += 0.12;
    if (status === "loose") penalty += 0.10;
  } else if (fitPreference === "relaxed") {
    if (status === "snug") penalty += 0.30;
    if (status === "loose") penalty = Math.max(0, penalty - 0.08);
  }

  return {
    supported: true,
    penalty: Math.round(penalty * 1000) / 1000,
    deltaCm,
    actualEaseCm,
    targetEaseCm,
    status,
    explanation,
  };
}
