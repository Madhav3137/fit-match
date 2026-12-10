import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { matchSize } from "@/lib/sizing/matcher";
import { BodyProfile } from "@/lib/sizing/types";
import { SizeChartData, MeasurementSemantics } from "@/lib/retailers/types";
import { saveAnalysis } from "@/lib/storage/analysis-store";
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
import { validateAndNormalizeSizeChart } from "@/lib/retailers/chart-validator";
import { validateCsrf } from "@/lib/security/csrf";
import { analyzeRateLimiter, getClientIp } from "@/lib/security/rate-limiter";
import { parseJsonBodyWithLimit } from "@/lib/security/request-body";

const INCH_TO_CM = 2.54;

const FORBIDDEN_GARMENT_FIELDS = ["chest", "waist", "hip", "shoulder", "inseam", "outseam", "length"];
const FORBIDDEN_BODY_FIELDS = [
  "chestMin", "chestMax",
  "waistMin", "waistMax",
  "hipMin", "hipMax",
  "inseamMin", "inseamMax",
  "outseamMin", "outseamMax",
];

const ManualAnalyzeBaseSchema = z.object({
  analysisId: z.string().optional(),
  url: z.string().url().optional(),
  productTitle: z.string().min(1, "Product title is required."),
  brand: z.string().min(1, "Brand name is required."),
  category: z.enum(["top", "trousers", "outerwear", "dress", "other"]),
  unit: z.enum(["cm", "in"]).default("cm"),
  profileData: z.any().optional(),
  fitPreference: z.enum(["slim", "regular", "relaxed"]).optional().default("regular"),
});

export const ManualAnalyzeSchema = z
  .object({
    analysisId: z.string().optional(),
    url: z.string().url().optional(),
    productTitle: z.string().min(1, "Product title is required."),
    brand: z.string().min(1, "Brand name is required."),
    category: z.enum(["top", "trousers", "outerwear", "dress", "other"]),
    chartType: z.enum(["body_ranges", "garment_measures"]).default("body_ranges"),
    unit: z.enum(["cm", "in"]).default("cm"),
    profileData: z.any().optional(),
    fitPreference: z.enum(["slim", "regular", "relaxed"]).optional().default("regular"),
    sizes: z.array(z.record(z.string(), z.any())).min(1, "At least one size definition is required."),
  })
  .superRefine((data, ctx) => {
    data.sizes.forEach((rawRow, idx) => {
      const label = rawRow.label;
      if (!label || typeof label !== "string" || label.trim() === "") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Size row at index ${idx} is missing a valid label string.`,
          path: ["sizes", idx, "label"],
        });
        return;
      }

      if (data.chartType === "body_ranges") {
        // 1. Reject any conflicting garment measure fields
        for (const field of FORBIDDEN_GARMENT_FIELDS) {
          if (field in rawRow && rawRow[field] !== undefined) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `Conflicting field '${field}' detected in body_ranges mode. Finished garment fields are not allowed in body range charts.`,
              path: ["sizes", idx, field],
            });
          }
        }

        // 2. Validate paired min/max bounds
        const pairs: Array<{ key: string; label: string; min?: any; max?: any }> = [
          { key: "chest", label: "Chest", min: rawRow.chestMin, max: rawRow.chestMax },
          { key: "waist", label: "Waist", min: rawRow.waistMin, max: rawRow.waistMax },
          { key: "hip", label: "Hips", min: rawRow.hipMin, max: rawRow.hipMax },
          { key: "inseam", label: "Inseam", min: rawRow.inseamMin, max: rawRow.inseamMax },
          { key: "outseam", label: "Outseam", min: rawRow.outseamMin, max: rawRow.outseamMax },
        ];

        let validRanges = 0;
        pairs.forEach((p) => {
          const hasMin = p.min !== undefined && p.min !== null;
          const hasMax = p.max !== undefined && p.max !== null;

          if (hasMin !== hasMax) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `Incomplete ${p.label} range for size "${label}": both minimum and maximum bounds are required.`,
              path: ["sizes", idx, hasMin ? `${p.key}Max` : `${p.key}Min`],
            });
          } else if (hasMin && hasMax) {
            const minNum = Number(p.min);
            const maxNum = Number(p.max);

            if (!Number.isFinite(minNum) || !Number.isFinite(maxNum)) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `Non-finite ${p.label} bounds for size "${label}".`,
                path: ["sizes", idx, `${p.key}Min`],
              });
            } else if (minNum <= 0 || maxNum <= 0) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `Invalid ${p.label} range for size "${label}": values must be greater than zero.`,
                path: ["sizes", idx, `${p.key}Min`],
              });
            } else if (minNum > maxNum) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `Reversed ${p.label} range for size "${label}": minimum (${minNum}) cannot exceed maximum (${maxNum}).`,
                path: ["sizes", idx, `${p.key}Min`],
              });
            } else {
              validRanges++;
            }
          }
        });

        if (validRanges === 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Size "${label}" must include at least one complete measurement range.`,
            path: ["sizes", idx],
          });
        }
      } else {
        // garment_measures mode
        // 1. Reject any conflicting body range min/max bounds
        for (const field of FORBIDDEN_BODY_FIELDS) {
          if (field in rawRow && rawRow[field] !== undefined) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `Conflicting field '${field}' detected in garment_measures mode. Range bounds are not allowed in finished garment charts.`,
              path: ["sizes", idx, field],
            });
          }
        }

        // 2. Validate individual finished garment dimensions
        const singleMeasures: Array<{ key: string; label: string; val?: any }> = [
          { key: "chest", label: "Chest", val: rawRow.chest },
          { key: "waist", label: "Waist", val: rawRow.waist },
          { key: "hip", label: "Hips", val: rawRow.hip },
          { key: "shoulder", label: "Shoulder", val: rawRow.shoulder },
          { key: "inseam", label: "Inseam", val: rawRow.inseam },
          { key: "outseam", label: "Outseam", val: rawRow.outseam },
          { key: "length", label: "Length", val: rawRow.length },
        ];

        let validMeasures = 0;
        singleMeasures.forEach((m) => {
          if (m.val !== undefined && m.val !== null) {
            const num = Number(m.val);
            if (!Number.isFinite(num)) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `Non-finite ${m.label} measurement for size "${label}".`,
                path: ["sizes", idx, m.key],
              });
            } else if (num <= 0) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `Invalid ${m.label} measurement for size "${label}": value must be greater than zero.`,
                path: ["sizes", idx, m.key],
              });
            } else {
              validMeasures++;
            }
          }
        });

        if (validMeasures === 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Size "${label}" must include at least one valid finished garment measurement.`,
            path: ["sizes", idx],
          });
        }
      }
    });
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
            message: `Rate limit exceeded. Please wait ${rateCheck.resetInSeconds} seconds before submitting more charts.`,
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

    const parsed = ManualAnalyzeSchema.safeParse(bodyResult.data);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_CHART_DATA",
            message: "Validation failed for manual chart input.",
            details: parsed.error.flatten(),
          },
        },
        { status: 400 }
      );
    }

    const {
      url,
      productTitle,
      brand,
      category,
      chartType,
      unit,
      sizes,
      profileData,
      fitPreference,
    } = parsed.data;
    const analysisId = parsed.data.analysisId || generateSecureId("anlz_man");
    const scale = unit === "in" ? INCH_TO_CM : 1.0;

    // Structure into normalized SizeChartData format
    let sizeRows;

    if (chartType === "body_ranges") {
      sizeRows = sizes.map((s) => ({
        label: String(s.label).trim(),
        bodyRanges: {
          chest:
            s.chestMin !== undefined && s.chestMax !== undefined
              ? {
                  min: Math.round(Number(s.chestMin) * scale * 10) / 10,
                  max: Math.round(Number(s.chestMax) * scale * 10) / 10,
                }
              : undefined,
          waist:
            s.waistMin !== undefined && s.waistMax !== undefined
              ? {
                  min: Math.round(Number(s.waistMin) * scale * 10) / 10,
                  max: Math.round(Number(s.waistMax) * scale * 10) / 10,
                }
              : undefined,
          hip:
            s.hipMin !== undefined && s.hipMax !== undefined
              ? {
                  min: Math.round(Number(s.hipMin) * scale * 10) / 10,
                  max: Math.round(Number(s.hipMax) * scale * 10) / 10,
                }
              : undefined,
          inseam:
            s.inseamMin !== undefined && s.inseamMax !== undefined
              ? {
                  min: Math.round(Number(s.inseamMin) * scale * 10) / 10,
                  max: Math.round(Number(s.inseamMax) * scale * 10) / 10,
                }
              : undefined,
          outseam:
            s.outseamMin !== undefined && s.outseamMax !== undefined
              ? {
                  min: Math.round(Number(s.outseamMin) * scale * 10) / 10,
                  max: Math.round(Number(s.outseamMax) * scale * 10) / 10,
                }
              : undefined,
        },
        source: "manual" as const,
      }));
    } else {
      // garment_measures
      sizeRows = sizes.map((s) => {
        const toCm = (val: any) =>
          val !== undefined && val !== null && !isNaN(val) && Number(val) > 0
            ? Math.round(Number(val) * scale * 10) / 10
            : undefined;

        const rawSemantics = s.semantics || {};
        const garmentMeasureSemantics: Partial<Record<string, MeasurementSemantics>> = {};

        ["chest", "waist", "hip", "shoulder", "inseam", "outseam", "length"].forEach((dim) => {
          if (s[dim] !== undefined && s[dim] !== null) {
            garmentMeasureSemantics[dim] = (rawSemantics[dim] as MeasurementSemantics) || "unknown";
          }
        });

        return {
          label: String(s.label).trim(),
          garmentMeasures: {
            chest: toCm(s.chest),
            waist: toCm(s.waist),
            hip: toCm(s.hip),
            shoulder: toCm(s.shoulder),
            inseam: toCm(s.inseam),
            outseam: toCm(s.outseam),
            length: toCm(s.length),
          },
          garmentMeasureSemantics: garmentMeasureSemantics as any,
          source: "manual" as const,
        };
      });
    }

    const rawChartData: SizeChartData = {
      type: chartType,
      unit: "cm", // Values were scaled to cm
      originalUnit: unit,
      category,
      sizes: sizeRows,
      provenance: {
        sourceType: "manual",
        isEstimate: true,
        extractionMethod: "manual_entry",
        // Do NOT populate verifiedAt for manual entries
      },
    };

    // Strict validation and plausibility check on normalized data
    const validation = validateAndNormalizeSizeChart(rawChartData);
    if (!validation.isValid || !validation.normalizedChart) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_CHART_DATA",
            message: "Validation failed for size chart data.",
            details: validation.errors,
          },
        },
        { status: 400 }
      );
    }

    const chartData = validation.normalizedChart;

    let recommendation = null;
    if (profileData) {
      recommendation = matchSize(profileData as BodyProfile, chartData, fitPreference);
    }

    const payload = {
      analysisId,
      url: url || "",
      canonicalUrl: url || "",
      status: recommendation ? recommendation.status : "ready_for_matching",
      product: {
        title: productTitle,
        brand,
        category,
        evidence: ["user_manual_entry"],
        warnings: [
          ...(validation.warnings || []),
          chartType === "garment_measures"
            ? "Recommendation derived from manual garment measurement specifications (unverified user estimate)."
            : "Recommendation derived from manual body range bounds (unverified user estimate).",
        ],
      },
      chart: {
        status: "unverified",
        sourceType: "manual",
        // Do NOT set verifiedAt for manual entries
        chart: chartData,
      },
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

    await saveAnalysis(payload, {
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
          status: payload.status,
          recommendedSize: recommendation?.recommendedSize || null,
          confidence: recommendation?.confidence || null,
          snapshot: payload,
          createdAt: new Date(),
        });
      } catch {
        // Tolerated history write failure
      }
    }

    const response = NextResponse.json(payload, { status: 200 });
    if (newGuestCookie) {
      response.headers.set("Set-Cookie", newGuestCookie);
    }
    return response;
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: error.message || "Failed to process manual chart." } },
      { status: 500 }
    );
  }
}
