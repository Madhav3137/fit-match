import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST as registerPOST } from "@/app/api/auth/register/route";
import { GET as analysesGET, POST as analysesPOST } from "@/app/api/analyses/route";
import { GET as analysisGET, DELETE as analysisDELETE } from "@/app/api/analysis/[id]/route";
import { POST as manualAnalyzePOST } from "@/app/api/analyze/manual/route";
import { POST as analyzePOST } from "@/app/api/analyze/route";
import { saveAnalysis, getAnalysis, deleteAnalysis } from "@/lib/storage/analysis-store";
import { _resetDbInstanceForTesting } from "@/lib/db";
import { validateSafeUrl, isPrivateIPv6, safeFetchHtml } from "@/lib/security/url-safety";
import { detectGarmentCategory } from "@/lib/retailers/generic-adapter";
import { TableChartExtractor } from "@/lib/retailers/table-extractor";
import { validateAndNormalizeSizeChart } from "@/lib/retailers/chart-validator";
import { matchSize } from "@/lib/sizing/matcher";
import { hashSessionToken } from "@/lib/auth/session";
import { extractionCache } from "@/lib/retailers/cache";

function extractCookieValue(setCookieHeader: string, cookieName: string): string {
  const escaped = cookieName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = setCookieHeader.match(new RegExp(`${escaped}=([^;]+)`));
  return match ? `${cookieName}=${match[1]}` : "";
}

async function createTestUser(tag: string) {
  const unique = `${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const email = `${unique}@fitmatch-audit.test`;
  const req = new NextRequest("http://localhost:3000/api/auth/register", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-forwarded-for": `203.0.113.${Math.floor(Math.random() * 200) + 10}`,
    },
    body: JSON.stringify({
      email,
      password: "AuditPassword123!",
      name: `Audit User ${tag}`,
    }),
  });
  const res = await registerPOST(req);
  expect(res.status).toBe(201);
  const setCookie = res.headers.get("set-cookie") || "";
  return {
    email,
    cookie: extractCookieValue(setCookie, "fitmatch_session"),
  };
}

describe("Final Audit Regressions — Security, Persistence, Extraction & Sizing", () => {
  beforeEach(() => {
    extractionCache.clear();
    vi.restoreAllMocks();
  });

  describe("1. Analysis Persistence & Multi-Tenant Ownership Isolation", () => {
    it("persists guest analysis runs across DB instance resets and isolates from other guests", async () => {
      const manualReq = new NextRequest("http://localhost:3000/api/analyze/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productTitle: "Audit Merinos Polo",
          brand: "Audit Atelier",
          category: "top",
          chartType: "body_ranges",
          unit: "cm",
          profileData: {
            unit: "cm",
            heightCm: 178,
            chestCm: 98,
            waistCm: 83,
            fitPreference: "regular",
          },
          sizes: [
            { label: "S", chestMin: 88, chestMax: 94, waistMin: 74, waistMax: 80 },
            { label: "M", chestMin: 95, chestMax: 101, waistMin: 81, waistMax: 87 },
            { label: "L", chestMin: 102, chestMax: 108, waistMin: 88, waistMax: 94 },
          ],
        }),
      });

      const manualRes = await manualAnalyzePOST(manualReq);
      expect(manualRes.status).toBe(200);
      const created = await manualRes.json();
      expect(created.analysisId).toBeTruthy();

      const setCookie = manualRes.headers.get("set-cookie") || "";
      expect(setCookie).toContain("fitmatch_guest=");
      const guestCookie = extractCookieValue(setCookie, "fitmatch_guest");

      // Simulate serverless cold start / separate instance
      _resetDbInstanceForTesting();

      // Same guest cookie can retrieve the run across instance boundary
      const ownerGetReq = new NextRequest(`http://localhost:3000/api/analysis/${created.analysisId}`, {
        method: "GET",
        headers: { Cookie: guestCookie },
      });
      const ownerGetRes = await analysisGET(ownerGetReq, {
        params: Promise.resolve({ id: created.analysisId }),
      });
      expect(ownerGetRes.status).toBe(200);
      const retrieved = await ownerGetRes.json();
      expect(retrieved.analysisId).toBe(created.analysisId);
      expect(retrieved.recommendation.recommendedSize).toBe("M");

      // Unauthenticated request without guest cookie is rejected (404)
      const anonGetReq = new NextRequest(`http://localhost:3000/api/analysis/${created.analysisId}`, {
        method: "GET",
      });
      const anonGetRes = await analysisGET(anonGetReq, {
        params: Promise.resolve({ id: created.analysisId }),
      });
      expect(anonGetRes.status).toBe(404);

      // Different guest token is rejected (404)
      const wrongGuestReq = new NextRequest(`http://localhost:3000/api/analysis/${created.analysisId}`, {
        method: "GET",
        headers: { Cookie: "fitmatch_guest=forged-different-token.invalid" },
      });
      const wrongGuestRes = await analysisGET(wrongGuestReq, {
        params: Promise.resolve({ id: created.analysisId }),
      });
      expect(wrongGuestRes.status).toBe(404);
    });

    it("rejects malformed analysis IDs with 400 INVALID_ID", async () => {
      const badReq = new NextRequest("http://localhost:3000/api/analysis/..", { method: "GET" });
      const badRes = await analysisGET(badReq, {
        params: Promise.resolve({ id: "..$bad" }),
      });
      expect(badRes.status).toBe(400);
      const data = await badRes.json();
      expect(data.error.code).toBe("INVALID_ID");
    });

    it("blocks cross-user overwrite via POST /api/analyses and strips forged isVerified claims", async () => {
      const userA = await createTestUser("owner_a");
      const userB = await createTestUser("attacker_b");
      const targetId = `an_own_${Date.now()}`;

      // User A saves an analysis with manual provenance (forging isVerified: true in payload)
      const saveAReq = new NextRequest("http://localhost:3000/api/analyses", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: userA.cookie },
        body: JSON.stringify({
          analysisId: targetId,
          status: "completed",
          product: { title: "User A Garment", brand: "A Studio", category: "top" },
          chart: {
            provenance: { sourceType: "manual", isVerified: true, extractionMethod: "manual_entry" },
          },
          recommendation: { recommendedSize: "M", confidence: "medium", isVerified: true },
        }),
      });
      const saveARes = await analysesPOST(saveAReq);
      expect(saveARes.status).toBe(200);
      const saveAData = await saveARes.json();
      expect(saveAData.success).toBe(true);

      // User B tries to overwrite User A's analysisId
      const saveBReq = new NextRequest("http://localhost:3000/api/analyses", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: userB.cookie },
        body: JSON.stringify({
          analysisId: targetId,
          status: "completed",
          product: { title: "Hijacked Title", brand: "Evil", category: "top" },
          recommendation: { recommendedSize: "XXL", confidence: "high", isVerified: true },
        }),
      });
      const saveBRes = await analysesPOST(saveBReq);
      expect(saveBRes.status).toBe(404);

      // Verify User A's original record is intact
      const getAReq = new NextRequest(`http://localhost:3000/api/analysis/${targetId}`, {
        method: "GET",
        headers: { Cookie: userA.cookie },
      });
      const getARes = await analysisGET(getAReq, { params: Promise.resolve({ id: targetId }) });
      expect(getARes.status).toBe(200);
      const recordA = await getARes.json();
      expect(recordA.product.title).toBe("User A Garment");
      expect(recordA.recommendation.isVerified).toBe(false);

      // Cleanup User A analysis via DELETE
      const delAReq = new NextRequest(`http://localhost:3000/api/analysis/${targetId}`, {
        method: "DELETE",
        headers: { Cookie: userA.cookie },
      });
      const delARes = await analysisDELETE(delAReq, { params: Promise.resolve({ id: targetId }) });
      expect(delARes.status).toBe(200);
    });

    it("supports validated pagination on GET /api/analyses", async () => {
      const user = await createTestUser("pager");

      const invalidLimitReq = new NextRequest("http://localhost:3000/api/analyses?limit=0", {
        method: "GET",
        headers: { Cookie: user.cookie },
      });
      const invalidLimitRes = await analysesGET(invalidLimitReq);
      expect(invalidLimitRes.status).toBe(400);

      const validReq = new NextRequest("http://localhost:3000/api/analyses?limit=10&offset=0", {
        method: "GET",
        headers: { Cookie: user.cookie },
      });
      const validRes = await analysesGET(validReq);
      expect(validRes.status).toBe(200);
      const payload = await validRes.json();
      expect(Array.isArray(payload.analyses)).toBe(true);
      expect(payload.pagination).toMatchObject({ limit: 10, offset: 0 });
    });

    it("requires ownership in analysis-store helpers directly", async () => {
      const id = `an_store_${Date.now()}`;
      const ownerHash = hashSessionToken("guest-owner-secret");
      const otherHash = hashSessionToken("guest-other-secret");

      await saveAnalysis(
        {
          analysisId: id,
          status: "completed",
          product: { title: "Direct Store Item" },
          chart: null,
          recommendation: { recommendedSize: "L" },
          createdAt: new Date().toISOString(),
        },
        { guestTokenHash: ownerHash }
      );

      expect(await getAnalysis(id, { guestTokenHash: ownerHash })).not.toBeNull();
      expect(await getAnalysis(id, { guestTokenHash: otherHash })).toBeNull();
      expect(await deleteAnalysis(id, { guestTokenHash: otherHash })).toBe(false);
      expect(await deleteAnalysis(id, { guestTokenHash: ownerHash })).toBe(true);
    });
  });

  describe("2. Request Body Size Limits & Malformed JSON Handling", () => {
    it("rejects malformed JSON on /api/analyze/manual with 400 INVALID_JSON", async () => {
      const req = new NextRequest("http://localhost:3000/api/analyze/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{bad json,,,",
      });
      const res = await manualAnalyzePOST(req);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error.code).toBe("INVALID_JSON");
    });

    it("rejects oversized request bodies exceeding 128KB even without Content-Length header", async () => {
      const hugePayload = JSON.stringify({
        productTitle: "A".repeat(140 * 1024),
        brand: "Big",
        category: "top",
        sizes: [{ label: "M", chestMin: 95, chestMax: 101 }],
      });
      const req = new NextRequest("http://localhost:3000/api/analyze/manual", {
        method: "POST",
        body: hugePayload,
      });
      const res = await manualAnalyzePOST(req);
      expect(res.status).toBe(413);
      const data = await res.json();
      expect(data.error.code).toBe("PAYLOAD_TOO_LARGE");
    });
  });

  describe("3. SSRF, IPv6, Credentials & Redirect Validation", () => {
    it("blocks URLs containing embedded credentials (username/password)", async () => {
      const res = await validateSafeUrl("https://admin:secret@example.com/product");
      expect(res.safe).toBe(false);
      expect(res.error).toContain("credentials");
    });

    it("blocks expanded and tunnelled private IPv6 addresses", () => {
      expect(isPrivateIPv6("[::1]")).toBe(true);
      expect(isPrivateIPv6("[fe80::1%eth0]")).toBe(true);
      expect(isPrivateIPv6("fc00::1234")).toBe(true);
      expect(isPrivateIPv6("fd12:3456:789a::1")).toBe(true);
      expect(isPrivateIPv6("64:ff9b::127.0.0.1")).toBe(true);
      expect(isPrivateIPv6("2002:7f00:1::1")).toBe(true);
      expect(isPrivateIPv6("2001:db8::1")).toBe(true);
      expect(isPrivateIPv6("2606:4700:4700::1111")).toBe(false);
    });

    it("blocks HTTP redirects pointing to internal/loopback hosts", async () => {
      const originalFetch = global.fetch;
      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 302,
        headers: new Headers({ location: "https://127.0.0.1/latest/meta-data/" }),
      } as any);

      try {
        const res = await safeFetchHtml("https://example.com/redirect-me");
        expect(res.ok).toBe(false);
        expect(res.error).toMatch(/loopback|blocked|private/i);
      } finally {
        global.fetch = originalFetch;
      }
    });

    it("returns HTTP 403 URL_BLOCKED when /api/analyze rejects an SSRF target", async () => {
      const req = new NextRequest("http://localhost:3000/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: "https://user:pass@169.254.169.254/latest" }),
      });
      const res = await analyzePOST(req);
      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.error.code).toBe("URL_BLOCKED");
    });
  });

  describe("4. Category Classification & Table Extraction", () => {
    it("classifies Dress Shirt and Short Sleeve T-Shirt as top rather than dress or other", () => {
      expect(detectGarmentCategory("Men's Classic Oxford Dress Shirt", "Button-down collar")).toBe("top");
      expect(detectGarmentCategory("Short Sleeve Heavyweight T-Shirt", "Pairs cleanly with sneakers")).toBe("top");
      expect(detectGarmentCategory("Tailored Wool Trousers", "Includes belt loops and side tabs")).toBe("trousers");
    });

    it("extracts range tables labeled 'Garment' as body_ranges instead of zero point measures", () => {
      const html = `
        <html><body>
          <h2>Garment Size Guide (cm)</h2>
          <table>
            <thead><tr><th>Size</th><th>Chest</th><th>Waist</th></tr></thead>
            <tbody>
              <tr><td>S</td><td>88 - 94</td><td>74 - 80</td></tr>
              <tr><td>M</td><td>95 - 101</td><td>81 - 87</td></tr>
            </tbody>
          </table>
        </body></html>
      `;
      const chart = TableChartExtractor.extractFromHtml(html, "top", "https://example.com/item");
      expect(chart).not.toBeNull();
      expect(chart!.type).toBe("body_ranges");
      expect(chart!.sizes[0].bodyRanges?.chest).toEqual({ min: 88, max: 94 });
      expect(chart!.sizes[1].bodyRanges?.waist).toEqual({ min: 81, max: 87 });
    });
  });

  describe("5. Sizing Engine Normalization & Edge-Case Guards", () => {
    it("never double-doubles flat_width dimensions when normalized chart is re-evaluated in matchSize", () => {
      const rawFlatChart = {
        unit: "cm" as const,
        type: "garment_measures" as const,
        category: "top" as const,
        provenance: { sourceType: "manual" as const, isVerified: false },
        sizes: [
          { label: "S", source: "manual" as const, garmentMeasures: { chest: 50, waist: 46 }, garmentMeasureSemantics: { chest: "flat_width" as const, waist: "flat_width" as const } },
          { label: "M", source: "manual" as const, garmentMeasures: { chest: 54, waist: 50 }, garmentMeasureSemantics: { chest: "flat_width" as const, waist: "flat_width" as const } },
          { label: "L", source: "manual" as const, garmentMeasures: { chest: 58, waist: 54 }, garmentMeasureSemantics: { chest: "flat_width" as const, waist: "flat_width" as const } },
        ],
      };

      const normalized = validateAndNormalizeSizeChart(rawFlatChart);
      expect(normalized.isValid).toBe(true);
      // 54cm flat_width doubled once -> 108cm
      expect(normalized.normalizedChart!.sizes[1].garmentMeasures?.chest).toBe(108);

      // Re-run matchSize passing normalized chart (must NOT become 216cm)
      const match = matchSize(
        { heightCm: 178, chestCm: 100, waistCm: 84, fitPreference: "regular" },
        normalized.normalizedChart!
      );

      expect(match.status).not.toBe("insufficient_data");
      expect(match.recommendedSize).toBe("M");
      const chestRow = match.comparisonTable?.find((r) => r.dimension === "chest");
      expect(chestRow?.recommendedGarmentMeasureCm).toBe(108);
    });

    it("rejects negative or zero measurements as insufficient_data instead of computing bogus scores", () => {
      const chart = {
        unit: "cm" as const,
        type: "body_ranges" as const,
        category: "top" as const,
        provenance: { sourceType: "manual" as const, isVerified: false },
        sizes: [
          { label: "M", source: "manual" as const, bodyRanges: { chest: { min: 95, max: 101 }, waist: { min: 81, max: 87 } } },
        ],
      };

      const res = matchSize(
        { heightCm: 175, chestCm: -10, waistCm: 0, fitPreference: "regular" },
        chart
      );
      expect(res.status).toBe("insufficient_data");
      expect(res.confidence).toBe("low");
      expect(res.recommendedSize).toBeUndefined();
    });

    it("breaks exact score ties deterministically between adjacent sizes", () => {
      const chart = {
        unit: "cm" as const,
        type: "body_ranges" as const,
        category: "top" as const,
        provenance: { sourceType: "manual" as const, isVerified: false },
        sizes: [
          { label: "S", source: "manual" as const, bodyRanges: { chest: { min: 88, max: 94 }, waist: { min: 76, max: 80 } } },
          { label: "M", source: "manual" as const, bodyRanges: { chest: { min: 98, max: 104 }, waist: { min: 84, max: 88 } } },
        ],
      };

      // Chest 96 & Waist 82 are equidistant from S.max (94/80) and M.min (98/84)
      const resA = matchSize({ heightCm: 176, chestCm: 96, waistCm: 82, fitPreference: "regular" }, chart);
      const resB = matchSize({ heightCm: 176, chestCm: 96, waistCm: 82, fitPreference: "regular" }, chart);
      expect(resA.recommendedSize).toBe(resB.recommendedSize);
      expect(["S", "M"]).toContain(resA.recommendedSize);
    });
  });
});
