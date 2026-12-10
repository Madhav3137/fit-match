import { NextRequest, NextResponse } from "next/server";
import { eq, desc, and, sql } from "drizzle-orm";
import { z } from "zod";
import { getSession, extractGuestToken, hashSessionToken, generateSecureId } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { savedAnalyses, analysisHistory, products, sizeChartSnapshots } from "@/lib/db/schema";
import { getAnalysis, isValidAnalysisId } from "@/lib/storage/analysis-store";
import { validateCsrf } from "@/lib/security/csrf";
import { parseJsonBodyWithLimit } from "@/lib/security/request-body";

const SaveAnalysisSchema = z.object({
  analysisId: z.string().min(4).max(120),
  url: z.string().optional(),
  canonicalUrl: z.string().optional(),
  status: z.string().optional(),
  product: z.record(z.string(), z.any()).optional(),
  profile: z.record(z.string(), z.any()).optional(),
  chart: z.any().optional(),
  recommendation: z.record(z.string(), z.any()).optional(),
});

function hasTrustedProductProvenance(chartData: any): boolean {
  const prov = chartData?.provenance;
  return (
    prov?.sourceType === "product" &&
    prov?.isVerified === true &&
    Boolean(prov?.verifiedAt) &&
    !prov?.isEstimate &&
    prov?.extractionMethod !== "fallback" &&
    prov?.extractionMethod !== "manual_entry"
  );
}

export async function GET(req: NextRequest) {
  try {
    const session = await getSession(req);
    if (!session) {
      return NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Authentication required to access saved analyses." } },
        { status: 401 }
      );
    }

    const searchParams = req.nextUrl.searchParams;
    const rawLimit = searchParams.get("limit");
    const rawOffset = searchParams.get("offset");

    let limit = 20;
    let offset = 0;

    if (rawLimit !== null) {
      if (!/^\d+$/.test(rawLimit)) {
        return NextResponse.json(
          { error: { code: "INVALID_PAGINATION", message: "limit must be a positive integer between 1 and 100." } },
          { status: 400 }
        );
      }
      limit = parseInt(rawLimit, 10);
      if (limit < 1 || limit > 100) {
        return NextResponse.json(
          { error: { code: "INVALID_PAGINATION", message: "limit must be between 1 and 100." } },
          { status: 400 }
        );
      }
    }

    if (rawOffset !== null) {
      if (!/^\d+$/.test(rawOffset)) {
        return NextResponse.json(
          { error: { code: "INVALID_PAGINATION", message: "offset must be a non-negative integer." } },
          { status: 400 }
        );
      }
      offset = parseInt(rawOffset, 10);
      if (offset < 0) {
        return NextResponse.json(
          { error: { code: "INVALID_PAGINATION", message: "offset must be >= 0." } },
          { status: 400 }
        );
      }
    }

    const db = await getDb();

    const [countResult, rows] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)` })
        .from(savedAnalyses)
        .where(eq(savedAnalyses.userId, session.user.id)),
      db
        .select()
        .from(savedAnalyses)
        .where(eq(savedAnalyses.userId, session.user.id))
        .orderBy(desc(savedAnalyses.createdAt))
        .limit(limit)
        .offset(offset),
    ]);

    const total = Number(countResult[0]?.count ?? 0);

    const list = rows.map((r) => ({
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
      savedAt: r.createdAt.toISOString(),
      createdAt: r.createdAt.toISOString(),
      profileUpdatedAtSnapshot:
        (r.profileSnapshot as any)?.updatedAt ||
        (r.profileSnapshot as any)?.createdAt ||
        r.createdAt.toISOString(),
    }));

    return NextResponse.json(
      {
        analyses: list,
        pagination: {
          total,
          limit,
          offset,
          hasMore: offset + list.length < total,
        },
      },
      { status: 200 }
    );
  } catch {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to list analyses." } },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const csrf = validateCsrf(req);
    if (!csrf.valid) {
      return NextResponse.json(
        { error: { code: "CSRF_FAILED", message: csrf.reason || "Cross-site request forgery check failed." } },
        { status: 403 }
      );
    }

    const session = await getSession(req);
    if (!session) {
      return NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Authentication required to save analysis." } },
        { status: 401 }
      );
    }

    const bodyResult = await parseJsonBodyWithLimit(req, 100 * 1024);
    if (!bodyResult.ok) {
      return NextResponse.json(
        { error: { code: bodyResult.code, message: bodyResult.message } },
        { status: bodyResult.status }
      );
    }

    const parsed = SaveAnalysisSchema.safeParse(bodyResult.data);
    if (!parsed.success || !isValidAnalysisId(parsed.data.analysisId)) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_PAYLOAD",
            message: "A valid analysisId is required.",
            details: parsed.success ? undefined : parsed.error.flatten(),
          },
        },
        { status: 400 }
      );
    }

    const record = parsed.data;
    const analysisId = record.analysisId;
    const db = await getDb();
    const now = new Date();

    // Prevent cross-user ID collision / overwrite (IDOR defense)
    const existingSaved = await db
      .select({ id: savedAnalyses.id, userId: savedAnalyses.userId })
      .from(savedAnalyses)
      .where(eq(savedAnalyses.id, analysisId))
      .limit(1);

    if (existingSaved.length > 0 && existingSaved[0].userId !== session.user.id) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Analysis record cannot be modified." } },
        { status: 404 }
      );
    }

    // Look up authoritative server run if available to avoid client-forged verification flags
    const rawGuest = await extractGuestToken(req);
    const guestTokenHash = rawGuest ? hashSessionToken(rawGuest) : null;
    const authoritativeRun = await getAnalysis(analysisId, {
      userId: session.user.id,
      guestTokenHash,
    });

    const productSnapshot = record.product || authoritativeRun?.product || {
      title: "Unknown Garment",
      brand: "Unknown Brand",
      category: "other",
    };

    const profileSnapshot = record.profile || {};
    const recommendation = record.recommendation || authoritativeRun?.recommendation || {};
    const chartData = authoritativeRun?.chart?.chart || record.chart?.chart || record.chart || {};

    // Verification is strictly derived from server-persisted run or strict provenance check
    const isVerified = authoritativeRun
      ? Boolean(authoritativeRun.recommendation?.isVerified && hasTrustedProductProvenance(authoritativeRun.chart?.chart))
      : Boolean(recommendation.isVerified && hasTrustedProductProvenance(chartData));

    // 1. Upsert or find Product record
    let productId: string | null = null;
    const canonicalUrl = record.url || record.canonicalUrl || authoritativeRun?.url;
    if (canonicalUrl) {
      const existingProds = await db
        .select({ id: products.id })
        .from(products)
        .where(eq(products.canonicalUrl, canonicalUrl))
        .limit(1);

      if (existingProds.length > 0) {
        productId = existingProds[0].id;
      } else {
        productId = generateSecureId("prod");
        await db.insert(products).values({
          id: productId,
          canonicalUrl,
          brand: productSnapshot.brand || "Brand",
          title: productSnapshot.title || "Product",
          category: productSnapshot.category || "top",
          imageUrl: productSnapshot.imageUrl || null,
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    // 2. Create SizeChartSnapshot
    const chartSnapshotId = generateSecureId("chart");
    await db.insert(sizeChartSnapshots).values({
      id: chartSnapshotId,
      productId: productId || null,
      chartType: chartData.type || "body_ranges",
      category: chartData.category || productSnapshot.category || "top",
      unit: chartData.unit || "cm",
      originalUnit: chartData.originalUnit || "cm",
      sourceType: chartData.provenance?.sourceType || "manual",
      extractionMethod: chartData.provenance?.extractionMethod || "unknown",
      isVerified,
      verifiedAt: isVerified ? now : null,
      rawChartData: chartData,
      createdAt: now,
    });

    const statusValue = recommendation.status || record.status || "ready_for_matching";

    // 3. Insert or update ONLY if owned by session.user.id
    if (existingSaved.length > 0) {
      await db
        .update(savedAnalyses)
        .set({
          status: statusValue,
          recommendedSize: recommendation.recommendedSize || null,
          confidence: recommendation.confidence || null,
          confidenceExplanation: recommendation.confidenceExplanation || null,
          isVerified,
          comparisonMatrix: recommendation.comparisonTable || null,
          coverage: recommendation.coverage || null,
          warnings: recommendation.warnings || productSnapshot.warnings || [],
          productSnapshot,
          profileSnapshot,
          updatedAt: now,
        })
        .where(and(eq(savedAnalyses.id, analysisId), eq(savedAnalyses.userId, session.user.id)));
    } else {
      await db.insert(savedAnalyses).values({
        id: analysisId,
        userId: session.user.id,
        productId: productId || null,
        productVariantId: null,
        chartSnapshotId,
        status: statusValue,
        recommendedSize: recommendation.recommendedSize || null,
        confidence: recommendation.confidence || null,
        confidenceExplanation: recommendation.confidenceExplanation || null,
        isVerified,
        comparisonMatrix: recommendation.comparisonTable || null,
        coverage: recommendation.coverage || null,
        warnings: recommendation.warnings || productSnapshot.warnings || [],
        productSnapshot,
        profileSnapshot,
        createdAt: now,
        updatedAt: now,
      });
    }

    // 4. Immutable Analysis History entry
    await db.insert(analysisHistory).values({
      id: generateSecureId("hist"),
      userId: session.user.id,
      analysisId,
      productId: productId || null,
      status: statusValue,
      recommendedSize: recommendation.recommendedSize || null,
      confidence: recommendation.confidence || null,
      snapshot: record,
      createdAt: now,
    });

    return NextResponse.json({ success: true, analysisId }, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to store analysis." } },
      { status: 500 }
    );
  }
}
