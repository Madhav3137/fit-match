import { NextRequest, NextResponse } from "next/server";
import { eq, and } from "drizzle-orm";
import { getSession, extractGuestToken, hashSessionToken } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { savedAnalyses, analysisHistory } from "@/lib/db/schema";
import { getAnalysis, deleteAnalysis, isValidAnalysisId } from "@/lib/storage/analysis-store";
import { validateCsrf } from "@/lib/security/csrf";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!id || !isValidAnalysisId(id)) {
      return NextResponse.json(
        { error: { code: "INVALID_ID", message: "Invalid analysis ID format." } },
        { status: 400 }
      );
    }

    const session = await getSession(req);
    const rawGuest = await extractGuestToken(req);
    const guestTokenHash = rawGuest ? hashSessionToken(rawGuest) : null;

    if (session) {
      // 1. Authenticated user: check savedAnalyses strictly scoped by userId
      const db = await getDb();
      const saved = await db
        .select()
        .from(savedAnalyses)
        .where(and(eq(savedAnalyses.id, id), eq(savedAnalyses.userId, session.user.id)))
        .limit(1);

      if (saved.length > 0) {
        const r = saved[0];
        return NextResponse.json(
          {
            analysisId: r.id,
            status: r.status,
            product: r.productSnapshot,
            profile: r.profileSnapshot,
            recommendation: {
              status: r.status,
              recommendedSize: r.recommendedSize,
              confidence: r.confidence,
              confidenceExplanation: r.confidenceExplanation,
              isVerified: r.isVerified,
              comparisonTable: r.comparisonMatrix,
              coverage: r.coverage,
              warnings: r.warnings || [],
            },
            isSaved: true,
            savedAt: r.createdAt.toISOString(),
            createdAt: r.createdAt.toISOString(),
          },
          { status: 200 }
        );
      }

      // 2. Check persistent analysis_runs owned by this user (or their own guest cookie prior to sign-in)
      const userRun = await getAnalysis(id, { userId: session.user.id, guestTokenHash });
      if (userRun) {
        return NextResponse.json({ ...userRun, isSaved: false }, { status: 200 });
      }

      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Analysis record not found." } },
        { status: 404 }
      );
    }

    // Unauthenticated guest: can ONLY access persistent guest runs matching their HttpOnly guest token
    if (!guestTokenHash) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Analysis record not found." } },
        { status: 404 }
      );
    }

    const guestAnalysis = await getAnalysis(id, { guestTokenHash });
    if (!guestAnalysis) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Analysis record not found." } },
        { status: 404 }
      );
    }

    return NextResponse.json(guestAnalysis, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: process.env.NODE_ENV === "production"
            ? "Failed to load analysis."
            : error.message || "Failed to load analysis.",
        },
      },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const csrf = validateCsrf(req);
    if (!csrf.valid) {
      return NextResponse.json(
        { error: { code: "CSRF_FAILED", message: csrf.reason || "Cross-site request forgery check failed." } },
        { status: 403 }
      );
    }

    const { id } = await params;
    if (!id || !isValidAnalysisId(id)) {
      return NextResponse.json(
        { error: { code: "INVALID_ID", message: "Invalid analysis ID format." } },
        { status: 400 }
      );
    }

    const session = await getSession(req);
    if (!session) {
      return NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Authentication required to delete analysis." } },
        { status: 401 }
      );
    }

    const db = await getDb();
    // Enforce user ownership at query level
    const deleted = await db
      .delete(savedAnalyses)
      .where(and(eq(savedAnalyses.id, id), eq(savedAnalyses.userId, session.user.id)))
      .returning();

    await db
      .delete(analysisHistory)
      .where(and(eq(analysisHistory.analysisId, id), eq(analysisHistory.userId, session.user.id)));

    const deletedRun = await deleteAnalysis(id, { userId: session.user.id });

    if (deleted.length === 0 && !deletedRun) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Analysis not found or unauthorized to delete." } },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, id }, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: process.env.NODE_ENV === "production"
            ? "Failed to delete analysis."
            : error.message || "Failed to delete analysis.",
        },
      },
      { status: 500 }
    );
  }
}
