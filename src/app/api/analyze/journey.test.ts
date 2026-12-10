import { describe, it, expect, beforeEach, vi } from "vitest";
import { POST as profilePOST, GET as profileGET } from "@/app/api/profile/route";
import { POST as registerPOST } from "@/app/api/auth/register/route";
import { POST as analyzePOST } from "@/app/api/analyze/route";
import { GET as getAnalysisGET, DELETE as deleteAnalysisDELETE } from "@/app/api/analysis/[id]/route";
import { GET as listAnalysesGET, POST as saveAnalysisPOST } from "@/app/api/analyses/route";
import { NextRequest } from "next/server";
import * as urlSafety from "@/lib/security/url-safety";

describe("FITMATCH End-to-End User Shopping & Sizing Journey (Phase 4)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  const mockShopifyHtml = `
    <!DOCTYPE html>
    <html>
      <head>
        <title>Heavyweight Oversized Boxy Tee - Atelier Studio</title>
        <meta property="og:title" content="Heavyweight Oversized Boxy Tee" />
        <meta property="og:brand" content="Atelier Studio" />
        <meta property="og:image" content="https://cdn.shopify.com/s/files/1/0001/tee-black.jpg" />
        <script src="https://cdn.shopify.com/s/files/1/0001/storefront.js"></script>
        <script type="application/ld+json">
        {
          "@context": "https://schema.org/",
          "@type": "Product",
          "name": "Heavyweight Oversized Boxy Tee",
          "brand": { "@type": "Brand", "name": "Atelier Studio" },
          "description": "Standard relaxed boxy tee in 280gsm organic cotton.",
          "offers": [
            {
              "@type": "Offer",
              "sku": "TEE-BLK-S",
              "price": 65,
              "priceCurrency": "USD",
              "availability": "https://schema.org/InStock",
              "itemOffered": { "@type": "Product", "name": "Size S" }
            },
            {
              "@type": "Offer",
              "sku": "TEE-BLK-M",
              "price": 65,
              "priceCurrency": "USD",
              "availability": "https://schema.org/InStock",
              "itemOffered": { "@type": "Product", "name": "Size M" }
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

  it("executes the complete 10-step shopping journey from profile to recommendation and history", async () => {
    // 0. User registers and establishes an authenticated session
    const regReq = new NextRequest("http://localhost:3000/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: `journey_${Date.now()}@atelier.test`,
        password: "Password123",
        name: "Journey Shopper",
      }),
    });
    const regRes = await registerPOST(regReq);
    expect(regRes.status).toBe(201);
    const sessionCookie = regRes.headers.get("set-cookie") || "";

    // 1. User creates calibrated measurement profile
    const profileReq = new NextRequest("http://localhost:3000/api/profile", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: sessionCookie,
      },
      body: JSON.stringify({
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
      }),
    });
    const profileRes = await profilePOST(profileReq);
    expect(profileRes.status).toBe(200);
    const profileBody = await profileRes.json();
    expect(profileBody.profile.id).toBeDefined();

    // 2. Mock safe fetch for valid Shopify product URL
    vi.spyOn(urlSafety, "validateSafeUrl").mockResolvedValue({
      safe: true,
      url: new URL("https://atelier-studio.myshopify.com/products/heavyweight-tee"),
    });

    vi.spyOn(urlSafety, "safeFetchHtml").mockResolvedValue({
      ok: true,
      status: 200,
      contentType: "text/html",
      url: "https://atelier-studio.myshopify.com/products/heavyweight-tee",
      html: mockShopifyHtml,
    });

    // 3. User enters product URL on /analyze
    const analyzeReq = new NextRequest("http://localhost:3000/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "https://atelier-studio.myshopify.com/products/heavyweight-tee",
        profileData: profileBody.profile,
        fitPreference: "regular",
      }),
    });
    const analyzeRes = await analyzePOST(analyzeReq);
    expect(analyzeRes.status).toBe(200);
    const analyzeBody = await analyzeRes.json();

    // 4. Retailer identified, product metadata and variants extracted
    expect(analyzeBody.product.brand).toBe("Atelier Studio");
    expect(analyzeBody.product.title).toBe("Heavyweight Oversized Boxy Tee");
    expect(analyzeBody.product.variants).toBeDefined();

    // 5. Size chart extracted and verified
    expect(analyzeBody.chart.status).toBe("found");
    expect(analyzeBody.chart.chart.provenance.isVerified).toBe(true);

    // 6. Sizing recommendation generated with high confidence
    expect(analyzeBody.recommendation).toBeDefined();
    expect(analyzeBody.recommendation.recommendedSize).toBe("M");
    expect(analyzeBody.recommendation.confidence).toBe("high");
    expect(analyzeBody.recommendation.confidenceExplanation).toContain("Product-specific verified size chart");

    // 7. Comparison matrix available with non-fabricated bounds
    expect(analyzeBody.recommendation.comparisonTable).toBeDefined();
    const chestComp = analyzeBody.recommendation.comparisonTable.find((c: any) => c.dimension === "chest");
    expect(chestComp).toBeDefined();
    expect(chestComp.userBodyCm).toBe(102);
    expect(chestComp.recommendedGarmentMeasureCm).toBe(110);
    expect(chestComp.fitStatus).toBe("ideal");

    // 8. User switches variant to Size S
    const switchVariantReq = new NextRequest("http://localhost:3000/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "https://atelier-studio.myshopify.com/products/heavyweight-tee",
        variantId: "TEE-BLK-S",
        profileData: profileBody.profile,
        fitPreference: "regular",
      }),
    });
    const switchRes = await analyzePOST(switchVariantReq);
    expect(switchRes.status).toBe(200);
    const switchBody = await switchRes.json();
    expect(switchBody.product.selectedVariantId).toBe("TEE-BLK-S");

    // 9. User saves the analysis to their wardrobe
    const analysisId = analyzeBody.analysisId;
    const saveReq = new NextRequest("http://localhost:3000/api/analyses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: sessionCookie,
      },
      body: JSON.stringify(analyzeBody),
    });
    const saveRes = await saveAnalysisPOST(saveReq);
    expect(saveRes.status).toBe(200);

    const getReq = new NextRequest(`http://localhost:3000/api/analysis/${analysisId}`, {
      headers: { Cookie: sessionCookie },
    });
    const getRes = await getAnalysisGET(getReq, { params: Promise.resolve({ id: analysisId }) });
    expect(getRes.status).toBe(200);
    const stored = await getRes.json();
    expect(stored.analysisId).toBe(analysisId);

    // 10. User deletes analysis record from wardrobe
    const deleteReq = new NextRequest(`http://localhost:3000/api/analysis/${analysisId}`, {
      headers: { Cookie: sessionCookie },
    });
    const deleteRes = await deleteAnalysisDELETE(deleteReq, { params: Promise.resolve({ id: analysisId }) });
    expect(deleteRes.status).toBe(200);

    const recheckReq = new NextRequest(`http://localhost:3000/api/analysis/${analysisId}`, {
      headers: { Cookie: sessionCookie },
    });
    const recheckRes = await getAnalysisGET(recheckReq, { params: Promise.resolve({ id: analysisId }) });
    expect(recheckRes.status).toBe(404);
  });
});
