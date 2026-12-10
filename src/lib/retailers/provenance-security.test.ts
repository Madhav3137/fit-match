import { describe, it, expect } from "vitest";
import { matchSize } from "../sizing/matcher";
import { BodyProfile } from "../sizing/types";
import { SizeChartData } from "./types";
import { GenericRetailerAdapter } from "./generic-adapter";
import { ShopifyRetailerAdapter } from "./shopify-adapter";

describe("Trusted Provenance Boundary & Anti-Forgery Defense", () => {
  const userProfile: BodyProfile = {
    heightCm: 180,
    chestCm: 98,
    waistCm: 84,
    fitPreference: "regular",
  };

  it("prevents unverified chart from receiving 'high' confidence even if caller claims sourceType: 'product'", () => {
    // Malicious or untrusted caller passes sourceType: "product" but isVerified is false or omitted
    const unverifiedChart: SizeChartData = {
      type: "body_ranges",
      unit: "cm",
      category: "top",
      sizes: [
        { label: "S", bodyRanges: { chest: { min: 88, max: 94 }, waist: { min: 74, max: 80 } }, source: "product_chart" },
        { label: "M", bodyRanges: { chest: { min: 95, max: 101 }, waist: { min: 81, max: 87 } }, source: "product_chart" },
      ],
      provenance: {
        sourceType: "product",
        verifiedAt: new Date().toISOString(),
        isVerified: false, // NOT validated through trusted adapter evidence
      },
    };

    const res = matchSize(userProfile, unverifiedChart);
    expect(res.status).toBe("recommended");
    expect(res.recommendedSize).toBe("M");
    // Strict boundary: must be capped at medium
    expect(res.confidence).toBe("medium");
  });

  it("prevents generic HTML table extractions from ever claiming verified product status", async () => {
    const htmlWithTable = `
      <html>
        <head><title>Random Brand Apparel</title></head>
        <body>
          <h2>Size Guide</h2>
          <table>
            <tr><th>Size</th><th>Chest (cm)</th><th>Waist (cm)</th></tr>
            <tr><td>S</td><td>88-92</td><td>76-80</td></tr>
            <tr><td>M</td><td>96-100</td><td>84-88</td></tr>
          </table>
        </body>
      </html>
    `;

    const genericAdapter = new GenericRetailerAdapter();
    const product = await genericAdapter.extractProduct(htmlWithTable, new URL("https://random-store.com/item"));
    const chart = await genericAdapter.extractSizeChart(product, htmlWithTable);

    expect(chart.status).toBe("found");
    expect(chart.sourceType).toBe("brand");
    expect(chart.chart?.provenance.isVerified).toBe(false);
    expect(chart.chart?.provenance.sourceType).toBe("brand");
    expect(chart.chart?.provenance.isEstimate).toBe(true);

    // Passed into matcher: confidence must be medium
    const res = matchSize(userProfile, chart.chart!);
    expect(res.confidence).toBe("medium");
  });

  it("prevents Shopify adapter from verifying charts lacking category required dimensions", async () => {
    const htmlWithIncompleteTable = `
      <html>
        <head>
          <script>window.Shopify = {};</script>
          <script type="application/ld+json">
          { "@context": "https://schema.org", "@type": "Product", "name": "Minimal Tee" }
          </script>
        </head>
        <body>
          <div class="product-description">
            <table>
              <tr><th>Size</th><th>Length (cm)</th></tr>
              <tr><td>S</td><td>70</td></tr>
              <tr><td>M</td><td>72</td></tr>
            </table>
          </div>
        </body>
      </html>
    `;

    const shopifyAdapter = new ShopifyRetailerAdapter();
    const url = new URL("https://boutique.com/products/minimal-tee");
    const product = await shopifyAdapter.extractProduct(htmlWithIncompleteTable, url);
    const chart = await shopifyAdapter.extractSizeChart(product, htmlWithIncompleteTable, url);

    // Tops require chest dimension to be verified
    expect(chart.status).toBe("found");
    expect(chart.chart?.provenance.isVerified).toBe(false);
    expect(chart.sourceType).toBe("brand");
  });

  it("prevents manual entry charts from forging product verification", () => {
    const forgedManualChart: SizeChartData = {
      type: "body_ranges",
      unit: "cm",
      category: "top",
      sizes: [
        { label: "M", bodyRanges: { chest: { min: 96, max: 100 }, waist: { min: 82, max: 86 } }, source: "manual" },
      ],
      provenance: {
        sourceType: "manual",
        isEstimate: true,
        isVerified: false,
        extractionMethod: "manual_entry",
      },
    };

    const res = matchSize(userProfile, forgedManualChart);
    expect(res.confidence).not.toBe("high");
  });
});

