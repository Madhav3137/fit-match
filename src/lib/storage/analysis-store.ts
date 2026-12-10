import { eq, and, gt, or, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { analysisRuns } from "@/lib/db/schema";
import { GUEST_RUN_TTL_MS } from "@/lib/auth/session";

export interface StoredAnalysis {
  analysisId: string;
  status: string;
  url?: string;
  canonicalUrl?: string;
  product: any;
  chart: any;
  recommendation: any;
  createdAt: string;
}

export interface AnalysisOwner {
  userId?: string | null;
  guestTokenHash?: string | null;
}

const VALID_ANALYSIS_ID_RE = /^[a-zA-Z0-9_-]{4,120}$/;

export function isValidAnalysisId(id: string): boolean {
  return VALID_ANALYSIS_ID_RE.test(id);
}

/**
 * Persists an analysis run in PostgreSQL (or PGlite in dev/test) scoped strictly
 * to the authenticated user OR an HttpOnly guest token hash.
 */
export async function saveAnalysis(
  record: StoredAnalysis,
  owner: AnalysisOwner
): Promise<void> {
  if (!record?.analysisId || !isValidAnalysisId(record.analysisId)) {
    throw new Error("Invalid analysisId.");
  }

  const userId = owner.userId || null;
  const guestTokenHash = userId ? null : owner.guestTokenHash || null;

  if (!userId && !guestTokenHash) {
    throw new Error("Analysis run must have either userId or guestTokenHash ownership.");
  }

  const db = await getDb();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + GUEST_RUN_TTL_MS);

  await db
    .insert(analysisRuns)
    .values({
      id: record.analysisId,
      userId,
      guestTokenHash,
      status: record.status || "ready_for_matching",
      payload: record,
      expiresAt,
      createdAt: record.createdAt ? new Date(record.createdAt) : now,
    })
    .onConflictDoNothing({ target: analysisRuns.id });
}

/**
 * Retrieves an analysis run only if owned by the requesting user or guest token.
 * Expired runs are ignored. Never returns records belonging to another user or guest.
 */
export async function getAnalysis(
  id: string,
  owner: AnalysisOwner
): Promise<StoredAnalysis | null> {
  if (!isValidAnalysisId(id)) return null;

  const userId = owner.userId || null;
  const guestTokenHash = owner.guestTokenHash || null;

  if (!userId && !guestTokenHash) {
    return null;
  }

  const db = await getDb();
  const now = new Date();

  let ownershipCondition;
  if (userId && guestTokenHash) {
    ownershipCondition = or(
      eq(analysisRuns.userId, userId),
      and(isNull(analysisRuns.userId), eq(analysisRuns.guestTokenHash, guestTokenHash))
    );
  } else if (userId) {
    ownershipCondition = eq(analysisRuns.userId, userId);
  } else {
    ownershipCondition = and(
      isNull(analysisRuns.userId),
      eq(analysisRuns.guestTokenHash, guestTokenHash!)
    );
  }

  const rows = await db
    .select({ payload: analysisRuns.payload })
    .from(analysisRuns)
    .where(
      and(
        eq(analysisRuns.id, id),
        gt(analysisRuns.expiresAt, now),
        ownershipCondition
      )
    )
    .limit(1);

  if (rows.length === 0) return null;
  return rows[0].payload as StoredAnalysis;
}

/**
 * Deletes an analysis run strictly if owned by the requesting user or guest token.
 */
export async function deleteAnalysis(
  id: string,
  owner: AnalysisOwner
): Promise<boolean> {
  if (!isValidAnalysisId(id)) return false;

  const userId = owner.userId || null;
  const guestTokenHash = owner.guestTokenHash || null;
  if (!userId && !guestTokenHash) return false;

  const db = await getDb();
  const ownershipCondition = userId
    ? eq(analysisRuns.userId, userId)
    : and(isNull(analysisRuns.userId), eq(analysisRuns.guestTokenHash, guestTokenHash!));

  const deleted = await db
    .delete(analysisRuns)
    .where(and(eq(analysisRuns.id, id), ownershipCondition))
    .returning();

  return deleted.length > 0;
}
