import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST } from "./route";
import { NextRequest } from "next/server";
import { extractionCache } from "@/lib/retailers/cache";
import * as urlSafety from "@/lib/security/url-safety";

describe("Analyze API Endpoint (POST /api/analyze)", () => {
  beforeEach(() => {
    extractionCache.clear();
    vi.restoreAllMocks();
  });

  it("rejects invalid or missing URL with 400", async () => {
    const req = new NextRequest("http://localhost:3000/api/analyze", {
      method: "POST",
      body: JSON.stringify({ url: "not-a-url" }),
      headers: { "Content-Type": "application/json" },
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error.code).toBe("INVALID_URL");
  });

  it("blocks insecure HTTP protocol with 403 SSRF prevention", async () => {
    const req = new NextRequest("http://localhost:3000/api/analyze", {
      method: "POST",
      body: JSON.stringify({ url: "http://insecure-site.com/shirt" }),
      headers: { "Content-Type": "application/json" },
    });

    const res = await POST(req);
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error.code).toBe("URL_BLOCKED");
  });

  it("blocks localhost/private IP destination with 403", async () => {
    const req = new NextRequest("http://localhost:3000/api/analyze", {
      method: "POST",
      body: JSON.stringify({ url: "https://localhost/admin" }),
      headers: { "Content-Type": "application/json" },
    });

    const res = await POST(req);
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error.code).toBe("URL_BLOCKED");
  });

  it("serves cached extraction when available", async () => {
    const targetUrl = "https://example.com/products/oxford-shirt";
    extractionCache.set(targetUrl, {
      product: {
        status: "success",
        retailer: "EXAMPLE",
        domain: "example.com",
        title: "Cached Oxford Shirt",
        category: "top",
        evidence: [],
        warnings: [],
      },
      chart: {
        status: "manual_required",
        sourceType: "manual",
        warnings: [],
      },
    });

    const req = new NextRequest("http://localhost:3000/api/analyze", {
      method: "POST",
      body: JSON.stringify({ url: targetUrl }),
      headers: { "Content-Type": "application/json" },
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.product.title).toBe("Cached Oxford Shirt");
  });

  it("executes full end-to-end integration: URL -> Adapter -> Extraction -> Sizing Engine -> Recommendation", async () => {
    const productHtmlFixture = `
      <!DOCTYPE html>
      <html>
        <head>
          <script type="application/ld+json">
          {
            "@context": "https://schema.org",
            "@type": "Product",
            "name": "Heavyweight Boxy Tee",
            "description": "Pre-shrunk 100% cotton tee.",
            "brand": { "@type": "Brand", "name": "STUDIO LABEL" },
            "image": "https://cdn.shopify.com/s/files/tee.jpg",
            "offers": [
              {
                "@type": "Offer",
                "name": "Black / Small",
                "sku": "TEE-BLK-S",
                "price": 50,
                "url": "https://demo-boutique.com/products/boxy-tee?variant=var_s"
              },
              {
                "@type": "Offer",
                "name": "Black / Medium",
                "sku": "TEE-BLK-M",
                "price": 50,
                "url": "https://demo-boutique.com/products/boxy-tee?variant=var_m"
              }
            ]
          }
          </script>
        </head>
        <body>
          <div class="product-description">
            <table>
              <thead>
                <tr>
                  <th>Size</th>
                  <th>Chest (cm)</th>
                  <th>Waist (cm)</th>
                </tr>
              </thead>
              <tbody>
                <tr><td>Small</td><td>88 - 94</td><td>74 - 80</td></tr>
                <tr><td>Medium</td><td>95 - 101</td><td>81 - 87</td></tr>
              </tbody>
            </table>
          </div>
        </body>
      </html>
    `;

    // Spy on safeFetchHtml to supply deterministic fixture without external network dependency
    vi.spyOn(urlSafety, "safeFetchHtml").mockResolvedValue({
      ok: true,
      status: 200,
      url: "https://demo-boutique.com/products/boxy-tee",
      html: productHtmlFixture,
      contentType: "text/html",
    });

    // Mock validateSafeUrl to approve test domain
    vi.spyOn(urlSafety, "validateSafeUrl").mockResolvedValue({
      safe: true,
      url: new URL("https://demo-boutique.com/products/boxy-tee"),
    });

    const userProfile = {
      heightCm: 180,
      chestCm: 98,
      waistCm: 84,
      fitPreference: "regular",
    };

    const req = new NextRequest("http://localhost:3000/api/analyze", {
      method: "POST",
      body: JSON.stringify({
        url: "https://demo-boutique.com/products/boxy-tee",
        variantId: "var_m",
        profileData: userProfile,
        fitPreference: "regular",
      }),
      headers: { "Content-Type": "application/json" },
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.analysisId).toMatch(/^anlz_/);
    expect(data.product.title).toBe("Heavyweight Boxy Tee");
    expect(data.product.brand).toBe("STUDIO LABEL");
    expect(data.product.selectedVariantId).toBe("var_m");
    expect(data.chart.status).toBe("found");
    expect(data.chart.sourceType).toBe("product");

    // Matcher recommendation assertions
    expect(data.recommendation).not.toBeNull();
    expect(data.recommendation.recommendedSize).toBe("Medium");
    expect(data.recommendation.confidence).toBe("high");
    expect(data.status).toBe("recommended");
  });
});
