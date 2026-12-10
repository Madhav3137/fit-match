import { ProductExtractionResult, ChartExtractionResult } from "../retailers/types";
import { RecommendationResult } from "../sizing/types";

export interface SavedProductRecord {
  analysisId: string;
  url: string;
  variantId?: string;
  product: ProductExtractionResult;
  chart: ChartExtractionResult;
  recommendation: RecommendationResult;
  savedAt: string;
  profileUpdatedAtSnapshot?: string;
  isHistorical?: boolean;
}

const SAVED_ANALYSES_KEY = "fitmatch_saved_analyses_v1";

/**
 * Retrieves all saved product analyses from localStorage.
 */
export function getSavedAnalyses(): SavedProductRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(SAVED_ANALYSES_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as SavedProductRecord[];
  } catch (err) {
    console.error("Failed to load saved analyses from localStorage", err);
    return [];
  }
}

/**
 * Retrieves a single saved analysis by its unique ID.
 */
export function getSavedAnalysisById(analysisId: string): SavedProductRecord | null {
  const all = getSavedAnalyses();
  return all.find((item) => item.analysisId === analysisId) || null;
}

/**
 * Saves or updates an analysis record in localStorage.
 */
export function saveAnalysisRecord(record: SavedProductRecord): void {
  if (typeof window === "undefined") return;
  try {
    const current = getSavedAnalyses();
    const filtered = current.filter((item) => item.analysisId !== record.analysisId);
    filtered.unshift({
      ...record,
      savedAt: record.savedAt || new Date().toISOString(),
    });
    // Keep up to 30 saved products
    localStorage.setItem(SAVED_ANALYSES_KEY, JSON.stringify(filtered.slice(0, 30)));
  } catch (err) {
    console.error("Failed to save analysis record", err);
  }
}

/**
 * Removes an analysis record by ID.
 */
export function removeSavedAnalysis(analysisId: string): void {
  if (typeof window === "undefined") return;
  try {
    const current = getSavedAnalyses();
    const updated = current.filter((item) => item.analysisId !== analysisId);
    localStorage.setItem(SAVED_ANALYSES_KEY, JSON.stringify(updated));
  } catch (err) {
    console.error("Failed to delete saved analysis", err);
  }
}

/**
 * Checks whether an analysis ID is currently saved.
 */
export function isAnalysisSaved(analysisId: string): boolean {
  const current = getSavedAnalyses();
  return current.some((item) => item.analysisId === analysisId);
}

/**
 * Evaluates whether an analysis record is historical relative to the latest user profile update.
 */
export function isHistoricalAnalysis(
  record: SavedProductRecord | any,
  currentProfileUpdatedAt?: string
): boolean {
  const snapshotTime =
    record.profileUpdatedAtSnapshot ||
    (record.profile as any)?.updatedAt ||
    record.savedAt;
  if (!currentProfileUpdatedAt || !snapshotTime) {
    return false;
  }
  return new Date(currentProfileUpdatedAt).getTime() > new Date(snapshotTime).getTime();
}

