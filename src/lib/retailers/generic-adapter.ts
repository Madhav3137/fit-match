import * as cheerio from "cheerio";
import {
  GarmentCategory,
  ProductExtractionResult,
  ChartExtractionResult,
  ProductVariant,
  RetailerAdapter,
  RetailerSupportStatus,
  SizeChartData,
} from "./types";
import { TableChartExtractor } from "./table-extractor";

function classifyFromCorpus(text: string): GarmentCategory {
  const normalized = text.toLowerCase();

  // 1. Explicit compound apparel phrases that would otherwise collide with dress/short/accessory words
  if (/\b(dress\s+shirt|button[- ]down\s+shirt|oxford\s+shirt|polo\s+shirt|short[- ]sleeve\s+(?:t-?shirt|tee|shirt|polo|blouse|top)|long[- ]sleeve\s+(?:t-?shirt|tee|shirt|polo|blouse|top)|sneaker\s+tee|graphic\s+tee)\b/i.test(normalized)) {
    return "top";
  }

  // 2. Explicit Non-Apparel Check (Footwear & Accessories) unless explicitly apparel
  const isApparelGraphic = /\b(tee|t-shirt|shirt|hoodie|sweatshirt|jacket|trouser|trousers|pant|pants|jean|jeans|chino|chinos|dress|coat|sweater|blazer)\b/i.test(normalized);

  if (!isApparelGraphic) {
    const footwearKeywords = [
      "shoe", "shoes", "boot", "boots", "sneaker", "sneakers", "loafer", "loafers",
      "sandal", "sandals", "mule", "mules", "clog", "clogs", "heel", "heels",
      "trainer", "trainers", "footwear", "slipper", "slippers",
    ];
    for (const w of footwearKeywords) {
      if (new RegExp(`\\b${w}\\b`, "i").test(normalized)) return "other";
    }

    const accessoryKeywords = [
      "belt", "belts", "scarf", "scarves", "tie", "necktie", "bowtie",
      "hat", "hats", "cap", "caps", "beanie", "beanies", "glove", "gloves",
      "mitten", "mittens", "sock", "socks", "bag", "bags", "tote", "totes",
      "backpack", "backpacks", "wallet", "wallets", "jewelry", "watch", "watches", "sunglasses",
    ];
    for (const w of accessoryKeywords) {
      if (new RegExp(`\\b${w}\\b`, "i").test(normalized)) return "other";
    }
  }

  // 3. Outerwear (high priority)
  const outerKeywords = [
    "jacket", "coat", "parka", "blazer", "trench", "trenchcoat", "bomber", "puffer",
    "outerwear", "windbreaker", "anorak", "overcoat", "pea coat", "fleece", "overshirt",
  ];
  for (const w of outerKeywords) {
    if (new RegExp(`\\b${w}\\b`, "i").test(normalized)) return "outerwear";
  }

  // 4. Tops (check before "dress" if "shirt" is present, and before "short" trousers)
  const topKeywords = [
    "shirt", "t-shirt", "tee", "top", "blouse", "sweater", "hoodie", "knit", "knitwear",
    "cardigan", "sweatshirt", "polo", "tank", "jersey", "pullover", "henley", "crewneck",
  ];
  for (const w of topKeywords) {
    if (new RegExp(`\\b${w}\\b`, "i").test(normalized)) return "top";
  }

  // 5. Dresses & One-Piece Garments
  const dressKeywords = ["dress", "shirtdress", "gown", "jumpsuit", "romper"];
  for (const w of dressKeywords) {
    if (new RegExp(`(?:\\b|_)${w}(?:es|s)?\\b`, "i").test(normalized)) return "dress";
  }

  // 6. Trousers, Bottoms, and Skirts (avoid matching "short sleeve" or "short coat")
  const trouserKeywords = [
    "trouser", "trousers", "pant", "pants", "jean", "jeans", "denim", "chino", "chinos",
    "shorts", "jogger", "joggers", "cargo", "legging", "leggings", "sweatpant", "sweatpants",
    "slacks", "skirt", "skirts",
  ];
  for (const w of trouserKeywords) {
    if (new RegExp(`\\b${w}\\b`, "i").test(normalized)) return "trousers";
  }
  if (/\bshort\b(?!\s+(?:sleeve|sleeved|coat|jacket|dress|cardigan|length))/i.test(normalized)) {
    return "trousers";
  }

  return "other";
}

/**
 * Classifies garment category from text tokens (title, description, breadcrumbs).
 * Prioritizes primary title over secondary description styling copy,
 * and strictly isolates supported apparel from unsupported merchandise (footwear, accessories).
 */
export function detectGarmentCategory(text: string, secondaryText?: string): GarmentCategory {
  if (secondaryText !== undefined) {
    const primaryMatch = classifyFromCorpus(text);
    if (primaryMatch !== "other") return primaryMatch;
    // Check non-apparel explicitly in primary title before falling back to description
    const primaryLower = text.toLowerCase();
    if (/\b(shoe|shoes|boot|boots|sneaker|sneakers|loafer|sandal|heel|belt|scarf|hat|cap|beanie|glove|sock|bag|tote|backpack|wallet|sunglasses|watch)\b/i.test(primaryLower)) {
      return "other";
    }
    return classifyFromCorpus(secondaryText);
  }
  return classifyFromCorpus(text);
}

export class GenericRetailerAdapter implements RetailerAdapter {
  key = "generic";
  name = "Universal Parser";
  domains: string[] = [];
  supportStatus: RetailerSupportStatus = "beta";

  canHandle(url: URL): boolean {
    return true; // Fallback handler for all domains
  }

  async extractProduct(html: string, url: URL): Promise<ProductExtractionResult> {
    const $ = cheerio.load(html);
    const evidence: string[] = [];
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
          // If graph structure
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

                let sizeStr = offer.size ? String(offer.size) : "";
                let colorStr = offer.color ? String(offer.color) : "";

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
                  id: variantSku || `var_${variants.length + 1}`,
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

              if (Array.isArray(p.hasVariant)) {
                p.hasVariant.forEach((v: any) => {
                  if (v.size) availableSizes.add(String(v.size));
                });
              }
            }
          }
        }
      } catch {
        // Silently continue through subsequent JSON-LD tags
      }
    });

    // 2. OpenGraph Fallback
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
        // Infer from domain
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

    if (!title) {
      warnings.push("Product title could not be automatically confirmed.");
      return {
        status: "partial",
        retailer: brand || url.hostname,
        domain: url.hostname,
        title: "Garment Item",
        brand: brand || url.hostname,
        category,
        evidence,
        warnings,
      };
    }

    return {
      status: "success",
      retailer: brand || url.hostname,
      domain: url.hostname,
      title,
      brand,
      category,
      imageUrl,
      description,
      availableSizes: Array.from(availableSizes),
      variants: variants.length > 0 ? variants : undefined,
      canonicalUrl: url.toString(),
      evidence,
      warnings,
    };
  }

  async extractSizeChart(product: ProductExtractionResult, html: string, url?: URL): Promise<ChartExtractionResult> {
    const category = product.category || "top";
    const targetUrl = url ? url.toString() : product.canonicalUrl;

    // Check if static HTML contains an extractable size chart table
    const tableChart = TableChartExtractor.extractFromHtml(html, category, targetUrl);
    if (tableChart) {
      return {
        status: "found",
        chart: {
          ...tableChart,
          provenance: {
            ...tableChart.provenance,
            sourceType: "brand", // Generic extraction is brand-level, NOT verified product-specific
            isVerified: false,
            isEstimate: true,
            verifiedAt: undefined,
            verificationEvidence: ["generic_html_table_extracted"],
          },
        },
        sourceUrl: targetUrl,
        sourceType: "brand",
        warnings: [
          "Size chart was extracted by universal parser without retailer-specific verification; treated as brand estimate.",
        ],
      };
    }

    // If a clean size chart is not embedded in the initial static HTML (common in modern single-page apps),
    // report manual_required with honest transparency per 01_PRODUCT_REQUIREMENTS.md.
    const warnings: string[] = [
      "Retailer size chart is rendered client-side or behind dynamic modal. Manual chart fallback activated.",
    ];

    return {
      status: "manual_required",
      sourceType: "manual",
      warnings,
    };
  }
}
