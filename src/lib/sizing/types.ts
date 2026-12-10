import { GarmentCategory, SizeChartData, SizeRow, MeasurementSemantics } from "../retailers/types";

export type FitPreference = "slim" | "regular" | "relaxed";

export interface BodyProfile {
  heightCm: number;
  chestCm?: number | null;
  waistCm: number;
  hipCm?: number | null;
  shoulderCm?: number | null;
  inseamCm?: number | null;
  outseamCm?: number | null;
  fitPreference: FitPreference;
}

export interface FitBreakdownItem {
  dimension: "height" | "chest" | "waist" | "hip" | "shoulder" | "inseam" | "outseam";
  label: string;
  userValueCm: number;
  rangeMinCm: number;
  rangeMaxCm: number;
  status: "ideal" | "snug" | "loose";
  deltaCm: number;
  explanation: string;
}

export interface AlternativeSize {
  size: string;
  tradeoff: string;
  scoreDifference: number;
}

export interface MeasurementCoverage {
  evaluatedDimensions: ("height" | "chest" | "waist" | "hip" | "shoulder" | "inseam" | "outseam")[];
  missingRequiredDimensions: string[];
  missingOptionalDimensions: string[];
  totalAvailableInChart: number;
}

export interface SizeComparisonDimension {
  dimension: "height" | "chest" | "waist" | "hip" | "shoulder" | "inseam" | "outseam";
  label: string;
  userBodyCm: number | null;
  recommendedGarmentMeasureCm: number | null;
  recommendedBodyRange?: { min: number; max: number } | null;
  appliedEaseCm?: number | null;
  deltaCm: number | null;
  fitStatus: "ideal" | "snug" | "loose" | "unavailable";
  fitInterpretation: string;
  semantics: MeasurementSemantics;
  isDoubled: boolean;
  adjacentSmallerMeasureCm?: number | null;
  adjacentLargerMeasureCm?: number | null;
}

export interface RecommendationResult {
  status: "recommended" | "low_confidence" | "no_match" | "insufficient_data";
  recommendedSize?: string;
  alternatives: AlternativeSize[];
  confidence: "high" | "medium" | "low";
  confidenceExplanation?: string;
  reasons: string[];
  missingMeasurements: string[];
  chartSource: string;
  isVerified?: boolean;
  disclaimer: string;
  fitBreakdown: FitBreakdownItem[];
  overallScore?: number;
  coverage?: MeasurementCoverage;
  comparisonTable?: SizeComparisonDimension[];
}

