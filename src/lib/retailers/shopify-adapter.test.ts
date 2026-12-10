import { describe, it, expect } from "vitest";
import { ShopifyRetailerAdapter } from "./shopify-adapter";

describe("ShopifyRetailerAdapter", () => {
  const adapter = new ShopifyRetailerAdapter();

  it("identifies Shopify product URLs", () => {
    expect(adapter.canHandle(new URL("https://boutique.com/products/relaxed-denim"))).toBe(true);
    expect(adapter.canHandle(new URL("https://zara.com/us/en/shirt-p123.html"))).toBe(false);
  });

  it("extracts variants and verified product size chart from Shopify HTML with JSON-LD", async () => {
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <script type="application/ld+json">
          {
            "@context": "https://schema.org",
            "@type": "Product",
            "name": "Classic Oxford Shirt",
            "description": "100% organic cotton oxford shirt.",
            "brand": {
              "@type": "Brand",
              "name": "EVERGREEN"
            },
            "image": "https://cdn.shopify.com/s/files/1/oxford.jpg",
            "offers": [
              {
                "@type": "Offer",
                "name": "Blue / Small",
                "sku": "OX-BLU-S",
                "price": 85,
                "priceCurrency": "USD",
                "availability": "https://schema.org/InStock",
                "url": "https://boutique.com/products/classic-oxford?variant=1001"
              },
              {
                "@type": "Offer",
                "name": "Blue / Medium",
                "sku": "OX-BLU-M",
                "price": 85,
                "priceCurrency": "USD",
                "availability": "https://schema.org/InStock",
                "url": "https://boutique.com/products/classic-oxford?variant=1002"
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
                  <th>Chest (in)</th>
                  <th>Waist (in)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Small</td>
                  <td>36 - 38</td>
                  <td>30 - 32</td>
                </tr>
                <tr>
                  <td>Medium</td>
                  <td>40 - 42</td>
                  <td>34 - 36</td>
                </tr>
              </tbody>
            </table>
          </div>
        </body>
      </html>
    `;

    const url = new URL("https://boutique.com/products/classic-oxford?variant=1002");
    const product = await adapter.extractProduct(html, url);

    expect(product.status).toBe("success");
    expect(product.title).toBe("Classic Oxford Shirt");
    expect(product.brand).toBe("EVERGREEN");
    expect(product.category).toBe("top");
    expect(product.variants).toBeDefined();
    expect(product.variants).toHaveLength(2);
    expect(product.variants![0].id).toBe("1001");
    expect(product.variants![0].size).toBe("Small");
    expect(product.variants![0].color).toBe("Blue");
    expect(product.selectedVariantId).toBe("1002");

    const chart = await adapter.extractSizeChart(product, html, url);
    expect(chart.status).toBe("found");
    expect(chart.chart).toBeDefined();
    expect(chart.chart!.sizes).toHaveLength(2);
    expect(chart.chart!.sizes[0].label).toBe("Small");
    expect(chart.chart!.unit).toBe("cm");
    expect(chart.chart!.provenance.isVerified).toBe(true);
    expect(chart.sourceType).toBe("product");
  });

  it("does not claim verification if HTML lacks Shopify signatures", async () => {
    const nonShopifyHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Non-Shopify Item</title>
        </head>
        <body>
          <table>
            <tr><th>Size</th><th>Chest</th></tr>
            <tr><td>M</td><td>100</td></tr>
          </table>
        </body>
      </html>
    `;

    const url = new URL("https://customstore.com/products/item-1");
    const product = await adapter.extractProduct(nonShopifyHtml, url);
    expect(product.evidence).not.toContain("shopify_platform_detected");

    const chart = await adapter.extractSizeChart(product, nonShopifyHtml, url);
    expect(chart.chart!.provenance.isVerified).toBe(false);
    expect(chart.sourceType).toBe("brand");
  });
});
