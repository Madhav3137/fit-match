import { NextRequest, NextResponse } from "next/server";
import { eq, and } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { userProfiles, savedAnalyses, analysisHistory, products, sizeChartSnapshots } from "@/lib/db/schema";
import { MeasurementProfileSchema } from "@/lib/validation/profile-schema";
import { validateCsrf } from "@/lib/security/csrf";
import { parseJsonBodyWithLimit } from "@/lib/security/request-body";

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
        { error: { code: "UNAUTHORIZED", message: "Authentication required to import data." } },
        { status: 401 }
      );
    }

    const bodyResult = await parseJsonBodyWithLimit(req, 200 * 1024);
    if (!bodyResult.ok) {
      return NextResponse.json(
        { error: { code: bodyResult.code, message: bodyResult.message } },
        { status: bodyResult.status }
      );
    }

    const body = bodyResult.data;
    const { profile, analyses } = body || {};

    const db = await getDb();
    const now = new Date();
    let profileImported = false;
    let importedCount = 0;
    let skippedCount = 0;
    const errors: string[] = [];

    // 1. Migrate Profile if provided
    if (profile && typeof profile === "object") {
      const parsedProfile = MeasurementProfileSchema.safeParse(profile);
      if (parsedProfile.success) {
        const val = parsedProfile.data;
        const existing = await db
          .select({ id: userProfiles.id })
          .from(userProfiles)
          .where(eq(userProfiles.userId, session.user.id))
          .limit(1);

        if (existing.length > 0) {
          await db
            .update(userProfiles)
            .set({
              name: val.name || "My Profile",
              unit: val.unit || "cm",
              heightCm: val.heightCm,
              chestCm: val.chestCm,
              waistCm: val.waistCm,
              hipCm: val.hipCm ?? null,
              shoulderCm: val.shoulderCm ?? null,
              inseamCm: val.inseamCm ?? null,
              outseamCm: val.outseamCm ?? null,
              fitPreference: val.fitPreference || "regular",
              consent: val.consentToStore ?? true,
              updatedAt: now,
            })
            .where(eq(userProfiles.userId, session.user.id));
        } else {
          await db.insert(userProfiles).values({
            id: `prof_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            userId: session.user.id,
            name: val.name || session.user.name || "My Profile",
            unit: val.unit || "cm",
            heightCm: val.heightCm,
            chestCm: val.chestCm,
            waistCm: val.waistCm,
            hipCm: val.hipCm ?? null,
            shoulderCm: val.shoulderCm ?? null,
            inseamCm: val.inseamCm ?? null,
            outseamCm: val.outseamCm ?? null,
            fitPreference: val.fitPreference || "regular",
            consent: val.consentToStore ?? true,
            createdAt: now,
            updatedAt: now,
          });
        }
        profileImported = true;
      } else {
        errors.push("Invalid profile data structure provided.");
      }
    }

    // 2. Migrate Saved Analyses
    if (Array.isArray(analyses)) {
      for (const item of analyses) {
        if (!item || !item.analysisId) {
          skippedCount++;
          continue;
        }

        const analysisId = String(item.analysisId).trim();

        // Check if user already has this analysis saved
        const existingAnalysis = await db
          .select({ id: savedAnalyses.id })
          .from(savedAnalyses)
          .where(and(eq(savedAnalyses.id, analysisId), eq(savedAnalyses.userId, session.user.id)))
          .limit(1);

        if (existingAnalysis.length > 0) {
          skippedCount++;
          continue;
        }

        const productSnapshot = item.product || {
          title: "Imported Garment",
          brand: "Unknown",
          category: "other",
        };

        const canonicalUrl = item.url || item.canonicalUrl;
        let productId: string | null = null;

        if (canonicalUrl) {
          const existingProd = await db
            .select({ id: products.id })
            .from(products)
            .where(eq(products.canonicalUrl, canonicalUrl))
            .limit(1);

          if (existingProd.length > 0) {
            productId = existingProd[0].id;
          } else {
            productId = `prod_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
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

        const chartData = item.chart?.chart || item.chart || {};
        // Guard against forged verification status during import
        const isVerifiedSource =
          chartData.provenance?.sourceType === "product_specific" &&
          Boolean(item.recommendation?.isVerified);

        const chartSnapshotId = `chart_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        await db.insert(sizeChartSnapshots).values({
          id: chartSnapshotId,
          productId: productId || null,
          chartType: chartData.type || "body_ranges",
          category: chartData.category || productSnapshot.category || "top",
          unit: chartData.unit || "cm",
          originalUnit: chartData.originalUnit || "cm",
          sourceType: chartData.provenance?.sourceType || "manual",
          extractionMethod: chartData.provenance?.extractionMethod || "imported",
          isVerified: isVerifiedSource,
          verifiedAt: isVerifiedSource ? now : null,
          rawChartData: chartData,
          createdAt: now,
        });

        const recommendation = item.recommendation || {};

        await db.insert(savedAnalyses).values({
          id: analysisId,
          userId: session.user.id,
          productId: productId || null,
          productVariantId: null,
          chartSnapshotId,
          status: recommendation.status || item.status || "ready_for_matching",
          recommendedSize: recommendation.recommendedSize || null,
          confidence: recommendation.confidence || null,
          confidenceExplanation: recommendation.confidenceExplanation || null,
          isVerified: isVerifiedSource,
          comparisonMatrix: recommendation.comparisonTable || null,
          coverage: recommendation.coverage || null,
          warnings: recommendation.warnings || productSnapshot.warnings || [],
          productSnapshot,
          profileSnapshot: item.profile || {},
          createdAt: now,
          updatedAt: now,
        });

        await db.insert(analysisHistory).values({
          id: `hist_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          userId: session.user.id,
          analysisId,
          productId: productId || null,
          status: recommendation.status || item.status || "ready_for_matching",
          recommendedSize: recommendation.recommendedSize || null,
          confidence: recommendation.confidence || null,
          snapshot: item,
          createdAt: now,
        });

        importedCount++;
      }
    }

    return NextResponse.json(
      {
        success: true,
        profileImported,
        importedAnalysesCount: importedCount,
        skippedCount,
        errors: errors.length > 0 ? errors : undefined,
      },
      { status: 200 }
    );
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to process import due to an internal error." } },
      { status: 500 }
    );
  }
}
