import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { validateSafeUrl, safeFetchHtml } from "@/lib/security/url-safety";
import { adapterRegistry } from "@/lib/retailers/adapter-registry";
import { extractionCache } from "@/lib/retailers/cache";
import { ProductExtractionResult, ChartExtractionResult } from "@/lib/retailers/types";
import { matchSize } from "@/lib/sizing/matcher";
import { BodyProfile } from "@/lib/sizing/types";
import {
  getSession,
  extractGuestToken,
  hashSessionToken,
  createGuestToken,
  createGuestCookie,
  generateSecureId,
} from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { analysisHistory } from "@/lib/db/schema";
import { saveAnalysis } from "@/lib/storage/analysis-store";
import { logger } from "@/lib/observability/logger";
import { validateCsrf } from "@/lib/security/csrf";
import { analyzeRateLimiter, getClientIp } from "@/lib/security/rate-limiter";
import { parseJsonBodyWithLimit } from "@/lib/security/request-body";

const AnalyzeRequestSchema = z.object({
  url: z.string().url("A valid product URL is required."),
  variantId: z.string().optional(),
  profileId: z.string().optional(),
  profileData: z.any().optional(),
  fitPreference: z.enum(["slim", "regular", "relaxed"]).optional().default("regular"),
});

export async function POST(req: NextRequest) {
  try {
    const csrf = validateCsrf(req);
    if (!csrf.valid) {
      return NextResponse.json(
        { error: { code: "CSRF_FAILED", message: csrf.reason || "Cross-site request forgery check failed." } },
        { status: 403 }
      );
    }

    const clientIp = getClientIp(req);
    const rateCheck = analyzeRateLimiter.check(clientIp);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: {
            code: "TOO_MANY_REQUESTS",
            message: `Rate limit exceeded. Please wait ${rateCheck.resetInSeconds} seconds before analyzing more URLs.`,
          },
        },
        {
          status: 429,
          headers: { "Retry-After": String(rateCheck.resetInSeconds) },
        }
      );
    }

    const bodyResult = await parseJsonBodyWithLimit(req, 100 * 1024);
    if (!bodyResult.ok) {
      return NextResponse.json(
        { error: { code: bodyResult.code, message: bodyResult.message } },
        { status: bodyResult.status }
      );
    }

    const parsed = AnalyzeRequestSchema.safeParse(bodyResult.data);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_URL",
            message: "Please enter a valid, complete web URL (e.g. https://...)",
            details: parsed.error.flatten(),
          },
        },
        { status: 400 }
      );
    }

    const { url, variantId } = parsed.data;

    // 1. SSRF & Protocol Safety Check
    const safety = await validateSafeUrl(url);
    if (!safety.safe || !safety.url) {
      logger.warn("Destination URL blocked by SSRF/protocol security policy", {
        event: "security_blocked",
        errorReason: safety.error,
      });
      return NextResponse.json(
        {
          error: {
            code: "URL_BLOCKED",
            message: safety.error || "The destination URL is disallowed by security policies.",
            action: "manual_entry",
          },
        },
        { status: 403 }
      );
    }

    let targetUrl = safety.url;
    let adapter = adapterRegistry.resolve(targetUrl);

    logger.info("Retailer adapter resolved", {
      event: "retailer_recognized",
      retailer: adapter.name,
      domain: targetUrl.hostname,
      adapter: adapter.key,
      supportStatus: adapter.supportStatus,
      variantId,
    });

    let productExtraction: ProductExtractionResult | null = null;
    let chartExtraction: ChartExtractionResult | null = null;

    const cached = extractionCache.get(url, variantId);
    if (cached) {
      productExtraction = cached.product;
      chartExtraction = cached.chart;
      logger.info("Extraction cache hit", {
        event: "cache_hit",
        domain: targetUrl.hostname,
        variantId,
      });
    } else {
      const cacheKey = extractionCache.buildKey(url, variantId);

      try {
        const extracted = await extractionCache.deduplicate(cacheKey, async () => {
          // Safe Server-side Fetch
          const fetchResult = await safeFetchHtml(url, { timeoutMs: 8000, maxBytes: 2 * 1024 * 1024 });

          if (!fetchResult.ok || !fetchResult.html) {
            const fetchError = new Error(fetchResult.error || "Unable to retrieve the retailer webpage.");
            (fetchError as any).status = fetchResult.status;
            (fetchError as any).code = fetchResult.code;
            throw fetchError;
          }

          let effectiveUrl = targetUrl;
          let effectiveAdapter = adapter;
          if (fetchResult.url) {
            try {
              const redirected = new URL(fetchResult.url);
              if (redirected.toString() !== targetUrl.toString()) {
                effectiveUrl = redirected;
                effectiveAdapter = adapterRegistry.resolve(redirected);
              }
            } catch {
              // Keep validated targetUrl
            }
          }

          // Product Metadata Extraction
          const prod = await effectiveAdapter.extractProduct(fetchResult.html, effectiveUrl);

          // Size Chart Extraction
          const ch = await effectiveAdapter.extractSizeChart(prod, fetchResult.html, effectiveUrl);

          return { product: prod, chart: ch };
        });

        productExtraction = extracted.product;
        chartExtraction = extracted.chart;

        // Store in Cache
        extractionCache.set(url, extracted, variantId);
      } catch (fetchErr: any) {
        const errStatus = fetchErr.status;
        const responseStatus =
          errStatus === 403 ? 403
          : errStatus === 413 ? 413
          : errStatus === 415 ? 415
          : errStatus === 504 ? 504
          : 422;
        const errorCode =
          fetchErr.code ||
          (errStatus === 403 ? "URL_BLOCKED"
          : errStatus === 413 ? "PAYLOAD_TOO_LARGE"
          : errStatus === 415 ? "UNSUPPORTED_CONTENT_TYPE"
          : errStatus === 504 ? "FETCH_TIMEOUT"
          : "FETCH_FAILED");

        return NextResponse.json(
          {
            error: {
              code: errorCode,
              message: fetchErr.message || "Unable to retrieve the retailer webpage.",
              action: "manual_entry",
            },
            product: {
              brand: targetUrl.hostname.replace(/^www\./, "").split(".")[0].toUpperCase(),
              domain: targetUrl.hostname,
            },
          },
          { status: responseStatus }
        );
      }
    }

    if (variantId && productExtraction) {
      productExtraction = {
        ...productExtraction,
        selectedVariantId: variantId,
      };
    }

    if (productExtraction && !productExtraction.canonicalUrl) {
      productExtraction = {
        ...productExtraction,
        canonicalUrl: targetUrl.toString(),
      };
    }

    const analysisId = generateSecureId("anlz");
    let recommendation = null;

    if (chartExtraction?.status === "found" && chartExtraction.chart && parsed.data.profileData) {
      recommendation = matchSize(
        parsed.data.profileData as BodyProfile,
        chartExtraction.chart,
        parsed.data.fitPreference
      );
    }

    const resultPayload = {
      analysisId,
      status: recommendation
        ? recommendation.status
        : chartExtraction?.status === "found"
        ? "ready_for_matching"
        : "chart_required",
      url: productExtraction?.canonicalUrl || targetUrl.toString(),
      product: productExtraction,
      chart: chartExtraction,
      recommendation,
      createdAt: new Date().toISOString(),
    };

    const session = await getSession(req);
    const rawGuest = await extractGuestToken(req);
    let newGuestCookie: string | null = null;
    let guestTokenHash: string | null = rawGuest ? hashSessionToken(rawGuest) : null;

    if (!session && !guestTokenHash) {
      const created = createGuestToken();
      guestTokenHash = created.tokenHash;
      newGuestCookie = createGuestCookie(created.token);
    }

    await saveAnalysis(resultPayload, {
      userId: session?.user.id ?? null,
      guestTokenHash,
    });

    if (session) {
      try {
        const db = await getDb();
        await db.insert(analysisHistory).values({
          id: generateSecureId("hist"),
          userId: session.user.id,
          analysisId,
          status: resultPayload.status,
          recommendedSize: recommendation?.recommendedSize || null,
          confidence: recommendation?.confidence || null,
          snapshot: resultPayload,
          createdAt: new Date(),
        });
      } catch {
        // Tolerated history write failure
      }
    }

    const response = NextResponse.json(resultPayload, { status: 200 });
    if (newGuestCookie) {
      response.headers.set("Set-Cookie", newGuestCookie);
    }
    return response;
  } catch (error: any) {
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: error.message || "An unexpected error occurred during URL analysis.",
        },
      },
      { status: 500 }
    );
  }
}
