import { describe, it, expect, beforeEach, vi } from "vitest";
import { POST as registerPOST } from "@/app/api/auth/register/route";
import { POST as loginPOST } from "@/app/api/auth/login/route";
import { POST as logoutPOST } from "@/app/api/auth/logout/route";
import { DELETE as accountDELETE } from "@/app/api/auth/account/route";
import { POST as profilePOST, GET as profileGET } from "@/app/api/profile/route";
import { POST as analyzePOST } from "@/app/api/analyze/route";
import { GET as getAnalysisGET, DELETE as deleteAnalysisDELETE } from "@/app/api/analysis/[id]/route";
import { GET as listAnalysesGET, POST as saveAnalysisPOST } from "@/app/api/analyses/route";
import { NextRequest } from "next/server";
import * as urlSafety from "@/lib/security/url-safety";
import { isHistoricalAnalysis } from "@/lib/storage/saved-analyses-storage";
import { evaluateGarmentMeasure, getEaseAllowance, normalizeGarmentMeasure } from "@/lib/sizing/ease";
import { getDb, _resetDbInstanceForTesting } from "@/lib/db";
import { users, products } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

describe("FITMATCH Phase 6: Real-World Integration & End-to-End QA", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  const mockShopifyHtml = `
    <!DOCTYPE html>
    <html>
      <head>
        <title>Minimalist Oversized Shirt - Studio Verite</title>
        <meta property="og:title" content="Minimalist Oversized Shirt" />
        <meta property="og:brand" content="Studio Verite" />
        <meta property="og:image" content="https://cdn.shopify.com/s/files/1/0002/shirt.jpg" />
        <script src="https://cdn.shopify.com/s/files/1/0002/storefront.js"></script>
        <script type="application/ld+json">
        {
          "@context": "https://schema.org/",
          "@type": "Product",
          "name": "Minimalist Oversized Shirt",
          "brand": { "@type": "Brand", "name": "Studio Verite" },
          "description": "Tailored luxury shirt in crisp poplin cotton.",
          "offers": [
            {
              "@type": "Offer",
              "sku": "SHIRT-WHT-S",
              "price": 120,
              "priceCurrency": "USD",
              "availability": "https://schema.org/InStock",
              "itemOffered": { "@type": "Product", "name": "Size S" }
            },
            {
              "@type": "Offer",
              "sku": "SHIRT-WHT-M",
              "price": 120,
              "priceCurrency": "USD",
              "availability": "https://schema.org/InStock",
              "itemOffered": { "@type": "Product", "name": "Size M" }
            },
            {
              "@type": "Offer",
              "sku": "SHIRT-WHT-L",
              "price": 120,
              "priceCurrency": "USD",
              "availability": "https://schema.org/InStock",
              "itemOffered": { "@type": "Product", "name": "Size L" }
            }
          ]
        }
        </script>
      </head>
      <body>
        <div class="product-description">
          <h2>Garment Specifications (cm)</h2>
          <table>
            <thead>
              <tr><th>Size</th><th>Chest (Circumference)</th><th>Waist</th></tr>
            </thead>
            <tbody>
              <tr><td>S</td><td>104</td><td>94</td></tr>
              <tr><td>M</td><td>110</td><td>100</td></tr>
              <tr><td>L</td><td>116</td><td>106</td></tr>
            </tbody>
          </table>
        </div>
      </body>
    </html>
  `;

  // =========================================================================
  // 1. COMPLETE 16-STEP USER JOURNEY (GUEST -> REGISTER -> RECOMMEND -> PURGE)
  // =========================================================================
  it("executes the complete 16-step user journey with full persistence and audit fidelity", async () => {
    const userEmail = `qa_journey_${Date.now()}@verite.test`;
    const userPass = "LuxurySecurity2026!";

    // --- STEP 1: Guest visits and attempts to fetch profile without auth ---
    const guestProfileReq = new NextRequest("http://localhost:3000/api/profile", {
      method: "GET",
    });
    const guestProfileRes = await profileGET(guestProfileReq);
    expect(guestProfileRes.status).toBe(401);

    // --- STEP 2: Product URL analysis as guest ---
    vi.spyOn(urlSafety, "validateSafeUrl").mockResolvedValue({
      safe: true,
      url: new URL("https://verite-atelier.myshopify.com/products/oversized-shirt"),
    });

    vi.spyOn(urlSafety, "safeFetchHtml").mockResolvedValue({
      ok: true,
      status: 200,
      contentType: "text/html",
      url: "https://verite-atelier.myshopify.com/products/oversized-shirt",
      html: mockShopifyHtml,
    });

    const guestAnalyzeReq = new NextRequest("http://localhost:3000/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "https://verite-atelier.myshopify.com/products/oversized-shirt",
        fitPreference: "regular",
      }),
    });
    const guestAnalyzeRes = await analyzePOST(guestAnalyzeReq);
    expect(guestAnalyzeRes.status).toBe(200);
    const guestAnalyzeBody = await guestAnalyzeRes.json();
    expect(guestAnalyzeBody.product.brand).toBe("Studio Verite");
    expect(guestAnalyzeBody.product.variants.length).toBe(3);
    expect(guestAnalyzeBody.chart.chart.provenance.isVerified).toBe(true);

    // --- STEP 3: Variant Selection (Size M) ---
    const selectedVariant = guestAnalyzeBody.product.variants.find((v: any) => v.sku === "SHIRT-WHT-M");
    expect(selectedVariant).toBeDefined();

    // --- STEP 4: User registers an authoritative account ---
    const regReq = new NextRequest("http://localhost:3000/api/auth/register", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Host: "localhost:3000",
        Origin: "http://localhost:3000",
      },
      body: JSON.stringify({
        email: userEmail,
        password: userPass,
        name: "QA Luxury Client",
      }),
    });
    const regRes = await registerPOST(regReq);
    expect(regRes.status).toBe(201);
    const sessionCookie = regRes.headers.get("set-cookie") || "";
    expect(sessionCookie).toContain("fitmatch_session=");

    // --- STEP 5: Create calibrated measurement profile (7 anthropometric dimensions) ---
    const initialProfileData = {
      unit: "cm",
      heightCm: 182,
      chestCm: 102,
      waistCm: 84,
      hipCm: 98,
      shoulderCm: 46,
      inseamCm: 82,
      outseamCm: 106,
      fitPreference: "regular",
      consentToStore: true,
    };
    const createProfileReq = new NextRequest("http://localhost:3000/api/profile", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Host: "localhost:3000",
        Origin: "http://localhost:3000",
        Cookie: sessionCookie,
      },
      body: JSON.stringify(initialProfileData),
    });
    const createProfileRes = await profilePOST(createProfileReq);
    expect(createProfileRes.status).toBe(200);
    const profileJson = await createProfileRes.json();
    const initialProfile = profileJson.profile;
    expect(initialProfile.chestCm).toBe(102);
    expect(initialProfile.outseamCm).toBe(106);

    // --- STEP 6: Execute full sizing analysis with calibrated profile ---
    const authAnalyzeReq = new NextRequest("http://localhost:3000/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "https://verite-atelier.myshopify.com/products/oversized-shirt",
        variantId: "SHIRT-WHT-M",
        profileData: initialProfile,
        fitPreference: "regular",
      }),
    });
    const authAnalyzeRes = await analyzePOST(authAnalyzeReq);
    expect(authAnalyzeRes.status).toBe(200);
    const analysisResult = await authAnalyzeRes.json();

    // Verify recommendations & honest confidence calibration
    expect(analysisResult.recommendation.recommendedSize).toBe("M");
    expect(analysisResult.recommendation.confidence).toBe("high");
    expect(analysisResult.recommendation.confidenceExplanation).toContain("Product-specific verified size chart");

    // --- STEP 7: Verify dimensional comparison matrix (SizeComparisonTable data) ---
    const compTable = analysisResult.recommendation.comparisonTable;
    expect(compTable).toBeDefined();
    expect(compTable.length).toBeGreaterThan(0);
    const chestRow = compTable.find((r: any) => r.dimension === "chest");
    expect(chestRow).toBeDefined();
    expect(chestRow.userBodyCm).toBe(102);
    expect(chestRow.recommendedGarmentMeasureCm).toBe(110);
    expect(chestRow.fitStatus).toBe("ideal");

    // --- STEP 8: Switch variant dynamically (Size S) and verify recalculated fit ---
    const switchVariantReq = new NextRequest("http://localhost:3000/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "https://verite-atelier.myshopify.com/products/oversized-shirt",
        variantId: "SHIRT-WHT-S",
        profileData: initialProfile,
        fitPreference: "regular",
      }),
    });
    const switchRes = await analyzePOST(switchVariantReq);
    expect(switchRes.status).toBe(200);
    const switchResult = await switchRes.json();
    expect(switchResult.product.selectedVariantId).toBe("SHIRT-WHT-S");

    // --- STEP 9: Save analysis to persistent wardrobe database ---
    const analysisId = analysisResult.analysisId;
    const saveReq = new NextRequest("http://localhost:3000/api/analyses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Host: "localhost:3000",
        Origin: "http://localhost:3000",
        Cookie: sessionCookie,
      },
      body: JSON.stringify({
        ...analysisResult,
        profile: initialProfile,
      }),
    });
    const saveRes = await saveAnalysisPOST(saveReq);
    expect(saveRes.status).toBe(200);

    // --- STEP 10: Inspect dashboard and saved wardrobe ---
    const listReq = new NextRequest("http://localhost:3000/api/analyses", {
      headers: { Cookie: sessionCookie },
    });
    const listRes = await listAnalysesGET(listReq);
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.analyses.length).toBe(1);
    expect(listJson.analyses[0].analysisId).toBe(analysisId);

    // --- STEP 11: Log out session ---
    const logoutReq = new NextRequest("http://localhost:3000/api/auth/logout", {
      method: "POST",
      headers: {
        Host: "localhost:3000",
        Origin: "http://localhost:3000",
        Cookie: sessionCookie,
      },
    });
    const logoutRes = await logoutPOST(logoutReq);
    expect(logoutRes.status).toBe(200);

    // Verify session is invalidated
    const verifyLogoutReq = new NextRequest("http://localhost:3000/api/profile", {
      headers: { Cookie: sessionCookie },
    });
    const verifyLogoutRes = await profileGET(verifyLogoutReq);
    expect(verifyLogoutRes.status).toBe(401);

    // --- STEP 12: Log back in with valid credentials ---
    const loginReq = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Host: "localhost:3000",
        Origin: "http://localhost:3000",
      },
      body: JSON.stringify({
        email: userEmail,
        password: userPass,
      }),
    });
    const loginRes = await loginPOST(loginReq);
    expect(loginRes.status).toBe(200);
    const newSessionCookie = loginRes.headers.get("set-cookie") || "";

    // Small delay to ensure timestamp advancement for drift detection
    await new Promise((r) => setTimeout(r, 60));

    // --- STEP 13: Update measurement profile (simulate physiological drift: waist expands 4cm) ---
    const updatedProfilePayload = {
      ...initialProfileData,
      waistCm: 88,
    };
    const updateProfileReq = new NextRequest("http://localhost:3000/api/profile", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Host: "localhost:3000",
        Origin: "http://localhost:3000",
        Cookie: newSessionCookie,
      },
      body: JSON.stringify(updatedProfilePayload),
    });
    const updateProfileRes = await profilePOST(updateProfileReq);
    expect(updateProfileRes.status).toBe(200);
    const updatedProfileJson = await updateProfileRes.json();
    const updatedProfile = updatedProfileJson.profile;
    expect(updatedProfile.waistCm).toBe(88);

    // --- STEP 14: Profile drift detection ---
    const savedRecord = listJson.analyses[0];
    const isDrifted = isHistoricalAnalysis(savedRecord, updatedProfile.updatedAt);
    expect(isDrifted).toBe(true);

    // --- STEP 15: Delete saved analysis record ---
    const deleteRecordReq = new NextRequest(`http://localhost:3000/api/analysis/${analysisId}`, {
      method: "DELETE",
      headers: {
        Host: "localhost:3000",
        Origin: "http://localhost:3000",
        Cookie: newSessionCookie,
      },
    });
    const deleteRecordRes = await deleteAnalysisDELETE(deleteRecordReq, {
      params: Promise.resolve({ id: analysisId }),
    });
    expect(deleteRecordRes.status).toBe(200);

    // Verify subsequent lookup returns 404
    const checkDeletedReq = new NextRequest(`http://localhost:3000/api/analysis/${analysisId}`, {
      headers: { Cookie: newSessionCookie },
    });
    const checkDeletedRes = await getAnalysisGET(checkDeletedReq, {
      params: Promise.resolve({ id: analysisId }),
    });
    expect(checkDeletedRes.status).toBe(404);

    // --- STEP 16: Complete Account Erasure (Cascade Deletion) ---
    const deleteAccountReq = new NextRequest("http://localhost:3000/api/auth/account", {
      method: "DELETE",
      headers: {
        Host: "localhost:3000",
        Origin: "http://localhost:3000",
        Cookie: newSessionCookie,
      },
    });
    const deleteAccountRes = await accountDELETE(deleteAccountReq);
    expect(deleteAccountRes.status).toBe(200);

    // Verify user is eradicated from database
    const db = await getDb();
    const userInDb = await db.select().from(users).where(eq(users.email, userEmail));
    expect(userInDb.length).toBe(0);

    // Verify shared catalog product remains intact
    const sharedProduct = await db
      .select()
      .from(products)
      .where(eq(products.canonicalUrl, "https://verite-atelier.myshopify.com/products/oversized-shirt"));
    expect(sharedProduct.length).toBeGreaterThan(0);
  });

  // =========================================================================
  // 2. MULTI-USER ISOLATION & ADVERSARIAL PRIVACY VERIFICATION
  // =========================================================================
  it("enforces absolute isolation between User A and User B across all endpoints", async () => {
    // Register User A
    const userAEmail = `user_a_${Date.now()}@test.internal`;
    const regARes = await registerPOST(
      new NextRequest("http://localhost:3000/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", Host: "localhost:3000", Origin: "http://localhost:3000" },
        body: JSON.stringify({ email: userAEmail, password: "PasswordA123!", name: "User A" }),
      })
    );
    const cookieA = regARes.headers.get("set-cookie") || "";

    // User A sets profile
    await profilePOST(
      new NextRequest("http://localhost:3000/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json", Host: "localhost:3000", Origin: "http://localhost:3000", Cookie: cookieA },
        body: JSON.stringify({
          unit: "cm",
          heightCm: 175,
          chestCm: 96,
          waistCm: 80,
          fitPreference: "slim",
          consentToStore: true,
        }),
      })
    );

    // User A saves an analysis
    const userAAnalysisId = `analysis_a_${Date.now()}`;
    await saveAnalysisPOST(
      new NextRequest("http://localhost:3000/api/analyses", {
        method: "POST",
        headers: { "Content-Type": "application/json", Host: "localhost:3000", Origin: "http://localhost:3000", Cookie: cookieA },
        body: JSON.stringify({
          analysisId: userAAnalysisId,
          product: { title: "User A Private Cashmere", canonicalUrl: `https://brand.com/cashmere_${Date.now()}` },
          recommendation: {
            recommendedSize: "S",
            confidence: "high",
            confidenceExplanation: "Accurate fit",
            comparisonTable: [],
          },
        }),
      })
    );

    // Register User B
    const userBEmail = `user_b_${Date.now()}@test.internal`;
    const regBRes = await registerPOST(
      new NextRequest("http://localhost:3000/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", Host: "localhost:3000", Origin: "http://localhost:3000" },
        body: JSON.stringify({ email: userBEmail, password: "PasswordB123!", name: "User B" }),
      })
    );
    const cookieB = regBRes.headers.get("set-cookie") || "";

    // Adversarial Check 1: User B cannot access User A's profile
    const profileBRes = await profileGET(
      new NextRequest("http://localhost:3000/api/profile", {
        headers: { Cookie: cookieB },
      })
    );
    const profileBJson = await profileBRes.json();
    expect(profileBJson.profile).toBeNull(); // User B has not created a profile yet

    // Adversarial Check 2: User B cannot read User A's analysis
    const getARes = await getAnalysisGET(
      new NextRequest(`http://localhost:3000/api/analysis/${userAAnalysisId}`, {
        headers: { Cookie: cookieB },
      }),
      { params: Promise.resolve({ id: userAAnalysisId }) }
    );
    expect(getARes.status).toBe(404);

    // Adversarial Check 3: User B cannot delete User A's analysis
    const deleteARes = await deleteAnalysisDELETE(
      new NextRequest(`http://localhost:3000/api/analysis/${userAAnalysisId}`, {
        method: "DELETE",
        headers: { Host: "localhost:3000", Origin: "http://localhost:3000", Cookie: cookieB },
      }),
      { params: Promise.resolve({ id: userAAnalysisId }) }
    );
    expect(deleteARes.status).toBe(404);

    // Adversarial Check 4: User B's dashboard does not leak User A's analysis
    const listBRes = await listAnalysesGET(
      new NextRequest("http://localhost:3000/api/analyses", {
        headers: { Cookie: cookieB },
      })
    );
    const listBJson = await listBRes.json();
    expect(listBJson.analyses.length).toBe(0);

    // Verify User A's analysis remains untouched and secure
    const verifyARes = await getAnalysisGET(
      new NextRequest(`http://localhost:3000/api/analysis/${userAAnalysisId}`, {
        headers: { Cookie: cookieA },
      }),
      { params: Promise.resolve({ id: userAAnalysisId }) }
    );
    expect(verifyARes.status).toBe(200);
  });

  // =========================================================================
  // 3. RETAILER EXTRACTION REALITY CHECK & NON-FABRICATION
  // =========================================================================
  it("enforces physical reality, provenance truthfulness, and non-fabrication in size chart extraction", async () => {
    // Case A: Generic HTML size table without retailer verification metadata
    const genericHtml = `
      <html>
        <body>
          <h2>Generic Sizing Guide</h2>
          <table>
            <tr><th>Size</th><th>Chest</th><th>Waist</th></tr>
            <tr><td>S</td><td>96</td><td>80</td></tr>
            <tr><td>M</td><td>102</td><td>86</td></tr>
          </table>
        </body>
      </html>
    `;

    vi.spyOn(urlSafety, "validateSafeUrl").mockResolvedValue({
      safe: true,
      url: new URL("https://independent-boutique.com/items/tee"),
    });

    vi.spyOn(urlSafety, "safeFetchHtml").mockResolvedValue({
      ok: true,
      status: 200,
      contentType: "text/html",
      url: "https://independent-boutique.com/items/tee",
      html: genericHtml,
    });

    const genericRes = await analyzePOST(
      new NextRequest("http://localhost:3000/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: "https://independent-boutique.com/items/tee",
          profileData: { chestCm: 100, waistCm: 84 },
          fitPreference: "regular",
        }),
      })
    );
    const genericBody = await genericRes.json();

    // Provenance must NEVER be marked verified for generic non-structured pages
    expect(genericBody.chart.chart.provenance.isVerified).toBe(false);
    // Confidence must be capped at medium (never high) for non-verified brand charts
    expect(genericBody.recommendation.confidence).not.toBe("high");

    // Case B: SPA Dynamic-Content Fallback (Zara / H&M without SSR table)
    // Must gracefully prompt manual drawer without fabricating fake measurements
    const spaClientRenderedHtml = `
      <html>
        <head><title>Zara Minimal Trench</title></head>
        <body>
          <div id="root">
            <!-- Client rendered React/Angular application with no SSR size table -->
            <p>Loading interactive size assistant...</p>
          </div>
        </body>
      </html>
    `;

    vi.spyOn(urlSafety, "validateSafeUrl").mockResolvedValue({
      safe: true,
      url: new URL("https://www.zara.com/us/en/oversized-trench-p01234.html"),
    });

    vi.spyOn(urlSafety, "safeFetchHtml").mockResolvedValue({
      ok: true,
      status: 200,
      contentType: "text/html",
      url: "https://www.zara.com/us/en/oversized-trench-p01234.html",
      html: spaClientRenderedHtml,
    });

    const spaRes = await analyzePOST(
      new NextRequest("http://localhost:3000/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: "https://www.zara.com/us/en/oversized-trench-p01234.html",
          profileData: { chestCm: 100, waistCm: 84 },
          fitPreference: "regular",
        }),
      })
    );
    const spaBody = await spaRes.json();
    expect(spaBody.chart.status).toBe("manual_required");
    expect(spaBody.chart.sourceType).toBe("manual");
    expect(spaBody.chart.warnings?.[0]).toContain("Zara size guides");
    // Never fabricates fake recommendations when chart is not found
    expect(spaBody.recommendation).toBeNull();
  });

  // =========================================================================
  // 4. SIZING ENGINE REGRESSION & PHYSICAL BOUNDS
  // =========================================================================
  it("enforces strict semantics doubling, unmodeled category isolation, and trouser length rules", () => {
    // 1. Circumference vs Flat Width Semantics
    const flatWidth = normalizeGarmentMeasure(54, "chest", "flat_width");
    expect(flatWidth.wasDoubled).toBe(true);
    expect(flatWidth.normalizedCm).toBe(108);

    const circumference = normalizeGarmentMeasure(108, "chest", "circumference");
    expect(circumference.wasDoubled).toBe(false);
    expect(circumference.normalizedCm).toBe(108);

    const unknownSemantics = normalizeGarmentMeasure(54, "chest", "unknown");
    expect(unknownSemantics.wasDoubled).toBe(false);
    expect(unknownSemantics.normalizedCm).toBe(54);

    // Ease evaluation for normalized value
    const flatWidthMeasure = evaluateGarmentMeasure(100, flatWidth.normalizedCm, "chest", "top", "regular");
    expect(flatWidthMeasure.supported).toBe(true);
    expect(flatWidthMeasure.status).toBe("ideal"); // 108 - 100 = 8cm ease (regular fit target is 8cm)

    // 2. Unmodeled Category Fallback Removal
    const unmodeledEase = getEaseAllowance("accessories" as any, "chest");
    expect(unmodeledEase).toBeNull();

    const unmodeledEvaluation = evaluateGarmentMeasure(
      100,
      100,
      "chest",
      "accessories" as any,
      "regular"
    );
    expect(unmodeledEvaluation.supported).toBe(false);

    // 3. Trouser Length Allowance Isolation
    const trouserInseam = evaluateGarmentMeasure(
      82,
      82,
      "inseam",
      "trousers",
      "regular"
    );
    expect(trouserInseam.supported).toBe(true);
    expect(trouserInseam.status).toBe("ideal"); // 82 - 82 = 0cm delta

    // Tops length must NOT inherit trouser length model
    const topsInseam = evaluateGarmentMeasure(
      82,
      82,
      "inseam",
      "top",
      "regular"
    );
    expect(topsInseam.supported).toBe(false);
  });

  // =========================================================================
  // 5. DATABASE INTEGRATION & PRODUCTION FAIL-FAST AUDIT
  // =========================================================================
  it("strictly enforces production database fail-fast when DATABASE_URL is missing", async () => {
    _resetDbInstanceForTesting();
    const origEnv = process.env.NODE_ENV;
    const origUrl = process.env.DATABASE_URL;

    try {
      (process.env as any).NODE_ENV = "production";
      delete process.env.DATABASE_URL;

      await expect(getDb()).rejects.toThrow(
        /DATABASE_URL environment variable is required in production/
      );
    } finally {
      (process.env as any).NODE_ENV = origEnv;
      if (origUrl) process.env.DATABASE_URL = origUrl;
      _resetDbInstanceForTesting();
    }
  });
});
