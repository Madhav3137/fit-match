import * as cheerio from "cheerio";
import {
  GarmentCategory,
  ProductExtractionResult,
  ChartExtractionResult,
  ProductVariant,
  RetailerAdapter,
  RetailerSupportStatus,
} from "./types";
import { detectGarmentCategory } from "./generic-adapter";
import { TableChartExtractor } from "./table-extractor";

export class ShopifyRetailerAdapter implements RetailerAdapter {
  key = "shopify";
  name = "Shopify Apparel";
  domains: string[] = []; // Matches via heuristic inspection
  supportStatus: RetailerSupportStatus = "active";

  canHandle(url: URL): boolean {
    // Detect typical Shopify product URL structure
    if (url.pathname.includes("/products/")) {
      return true;
    }
    return false;
  }

  isShopifyHtml(html: string): boolean {
    return (
      html.includes("cdn.shopify.com") ||
      html.includes("window.Shopify") ||
      html.includes("shopify-digital-wallet-support") ||
      html.includes("shopify-features")
    );
  }

  async extractProduct(html: string, url: URL): Promise<ProductExtractionResult> {
    const $ = cheerio.load(html);
    const isShopify = this.isShopifyHtml(html);
    const evidence: string[] = isShopify ? ["shopify_platform_detected"] : [];
    const warnings: string[] = [];

    let title: string | undefined;
    let brand: string | undefined;
    let imageUrl: string | undefined;
    let description: string | undefined;
    let category: GarmentCategory = "other";
    const availableSizes: Set<string> = new Set();
    const variants: ProductVariant[] = [];

    // 1. JSON-LD Extraction
    $('script[type="application/ld+json"]').each((_, el) => {
      try {
        const rawJson = $(el).contents().text().trim();
        if (!rawJson) return;
        const parsed = JSON.parse(rawJson);
        const items = Array.isArray(parsed) ? parsed : [parsed];

        for (const item of items) {
          const products = item["@graph"] ? item["@graph"].filter((g: any) => g["@type"] === "Product") : [item];

          for (const p of products) {
            if (p["@type"] === "Product" || p["@type"]?.includes?.("Product")) {
              evidence.push("schema_org_jsonld");
              if (!title && p.name) title = String(p.name);
              if (!brand) {
                if (typeof p.brand === "string") brand = p.brand;
                else if (p.brand?.name) brand = String(p.brand.name);
              }
              if (!imageUrl) {
                if (typeof p.image === "string") imageUrl = p.image;
                else if (Array.isArray(p.image) && p.image.length > 0) {
                  imageUrl = typeof p.image[0] === "string" ? p.image[0] : p.image[0]?.url;
                } else if (p.image?.url) imageUrl = p.image.url;
              }
              if (!description && p.description) description = String(p.description);

              // Process Offers / Variants (flatten AggregateOffer if nested)
              const rawOffers = Array.isArray(p.offers) ? p.offers : (p.offers ? [p.offers] : []);
              const offers = rawOffers.flatMap((o: any) =>
                o?.["@type"] === "AggregateOffer" && Array.isArray(o.offers) ? o.offers : [o]
              );
              for (const offer of offers) {
                const variantTitle = offer.name || offer.description || offer.itemOffered?.name || "";
                const variantSku = offer.sku ? String(offer.sku) : undefined;
                const variantPrice = offer.price ? parseFloat(offer.price) : undefined;
                const variantCurrency = offer.priceCurrency ? String(offer.priceCurrency) : undefined;
                const inStock = offer.availability?.includes("InStock") ?? true;

                // Extract variant ID from offer URL if present (e.g. ?variant=123456)
                let variantId = variantSku || `var_${variants.length + 1}`;
                if (offer.url) {
                  try {
                    const offerUrl = new URL(offer.url, url);
                    const varParam = offerUrl.searchParams.get("variant");
                    if (varParam) variantId = varParam;
                  } catch {
                    // Ignore parse error
                  }
                }

                // Try to isolate size and color from title
                let sizeStr = offer.size || "";
                let colorStr = offer.color || "";

                if (!sizeStr && variantTitle) {
                  const parts = variantTitle.split("/").map((s: string) => s.trim());
                  if (parts.length === 2) {
                    colorStr = parts[0];
                    sizeStr = parts[1];
                  } else {
                    sizeStr = variantTitle;
                  }
                }

                if (sizeStr) {
                  availableSizes.add(sizeStr);
                }

                variants.push({
                  id: variantId,
                  title: variantTitle || `${brand || ""} ${title || ""} Variant`,
                  sku: variantSku,
                  size: sizeStr || undefined,
                  color: colorStr || undefined,
                  price: variantPrice,
                  currency: variantCurrency,
                  inStock,
                  imageUrl: offer.image || imageUrl,
                });
              }
            }
          }
        }
      } catch {
        // Silently skip malformed JSON-LD scripts
      }
    });

    // 2. OpenGraph Fallbacks if JSON-LD missing
    if (!title) {
      const ogTitle = $('meta[property="og:title"]').attr("content");
      if (ogTitle) {
        title = ogTitle;
        evidence.push("open_graph_title");
      } else {
        const pageTitle = $("title").text().trim();
        if (pageTitle) {
          title = pageTitle.split(/[|\-–]/)[0].trim();
          evidence.push("html_title");
        }
      }
    }

    if (!imageUrl) {
      const ogImage = $('meta[property="og:image"]').attr("content");
      if (ogImage) {
        imageUrl = ogImage;
        evidence.push("open_graph_image");
      }
    }

    if (!description) {
      const ogDesc = $('meta[property="og:description"]').attr("content") || $('meta[name="description"]').attr("content");
      if (ogDesc) {
        description = ogDesc.trim();
        evidence.push("meta_description");
      }
    }

    if (!brand) {
      const ogSiteName = $('meta[property="og:site_name"]').attr("content");
      if (ogSiteName) {
        brand = ogSiteName;
        evidence.push("open_graph_site_name");
      } else {
        brand = url.hostname.replace(/^www\./, "").split(".")[0].toUpperCase();
      }
    }

    if (imageUrl && !imageUrl.startsWith("http")) {
      try {
        imageUrl = new URL(imageUrl, url).toString();
      } catch {
        // Keep as-is if invalid
      }
    }

    // Determine category (prioritize title over description styling copy)
    category = detectGarmentCategory(title || "", description || "");

    // Selected variant from query param ?variant=...
    const requestedVariant = url.searchParams.get("variant") || undefined;

    return {
      status: title ? "success" : "partial",
      retailer: brand || url.hostname,
      domain: url.hostname,
      title: title || "Apparel Item",
      brand: brand || url.hostname,
      category,
      imageUrl,
      description,
      availableSizes: Array.from(availableSizes),
      variants: variants.length > 0 ? variants : undefined,
      selectedVariantId: requestedVariant,
      canonicalUrl: url.toString(),
      evidence,
      warnings,
    };
  }

  async extractSizeChart(product: ProductExtractionResult, html: string, url?: URL): Promise<ChartExtractionResult> {
    const category = product.category || "top";
    const targetUrl = url ? url.toString() : product.canonicalUrl;

    const isShopify = this.isShopifyHtml(html);
    // Use TableChartExtractor to find and validate structured HTML size tables
    const chart = TableChartExtractor.extractFromHtml(html, category, targetUrl);

    if (chart) {
      // High confidence verification requires confirmed Shopify platform AND required dimensions
      const hasRequiredDims =
        category === "top" || category === "outerwear"
          ? chart.sizes.some((s) => s.bodyRanges?.chest || s.garmentMeasures?.chest)
          : category === "trousers"
          ? chart.sizes.some((s) => s.bodyRanges?.waist || s.garmentMeasures?.waist)
          : true;

      const isVerified = isShopify && hasRequiredDims;

      return {
        status: "found",
        chart: {
          ...chart,
          provenance: {
            ...chart.provenance,
            sourceType: isVerified ? "product" : "brand",
            isVerified,
            isEstimate: !isVerified,
            verifiedAt: isVerified ? new Date().toISOString() : undefined,
            verificationEvidence: isVerified ? ["shopify_verified_product_chart"] : ["unverified_table_extraction"],
          },
        },
        sourceUrl: targetUrl,
        sourceType: isVerified ? "product" : "brand",
        verifiedAt: isVerified ? new Date().toISOString() : undefined,
        warnings: isVerified ? [] : ["Size chart is not confirmed product-specific; evaluated as brand estimate."],
      };
    }

    // If no static table found in HTML, transparently return manual_required
    return {
      status: "manual_required",
      sourceType: "manual",
      warnings: [
        "Retailer size guide is loaded dynamically or rendered as an external image. Please confirm the chart dimensions below.",
      ],
    };
  }
}

