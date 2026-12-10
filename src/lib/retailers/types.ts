export type GarmentCategory = "top" | "trousers" | "outerwear" | "dress" | "other";

export type RetailerSupportStatus = "active" | "beta" | "manual_only" | "unsupported";

export type MeasurementSemantics = "circumference" | "flat_width" | "unknown";

export interface ExtractedDimensionRecord {
  dimension: string;
  sizeLabel: string;
  rawValue?: number;
  rawMin?: number;
  rawMax?: number;
  rawUnit: "cm" | "in";
  normalizedCm?: number;
  normalizedMinCm?: number;
  normalizedMaxCm?: number;
  semantics: MeasurementSemantics;
  wasDoubled: boolean;
  sourceLocation?: string;
}

export interface SizeRow {
  label: string; // e.g. XS, S, M, L, XL, 32
  bodyRanges?: Partial<
    Record<
      "height" | "chest" | "waist" | "hip" | "shoulder" | "inseam" | "outseam",
      { min: number; max: number }
    >
  >;
  garmentMeasures?: Partial<
    Record<"chest" | "waist" | "hip" | "shoulder" | "length" | "inseam" | "outseam", number>
  >;
  garmentMeasureSemantics?: Partial<
    Record<"chest" | "waist" | "hip" | "shoulder" | "length" | "inseam" | "outseam", MeasurementSemantics>
  >;
  normalizedFromFlatWidth?: Partial<
    Record<"chest" | "waist" | "hip" | "shoulder" | "length" | "inseam" | "outseam", boolean>
  >;
  source: "product_chart" | "brand_chart" | "manual";
  sourceUrl?: string;
  legMeasurementType?: "inseam" | "outseam" | "both" | "none";
}

export interface SizeChartData {
  type: "body_ranges" | "garment_measures";
  unit: "cm" | "in";
  originalUnit?: "cm" | "in";
  category: GarmentCategory;
  sizes: SizeRow[];
  variantId?: string;
  extractionAudit?: ExtractedDimensionRecord[];
  provenance: {
    sourceType: "product" | "brand" | "manual";
    sourceUrl?: string;
    verifiedAt?: string;
    isEstimate?: boolean;
    isVerified?: boolean;
    verificationEvidence?: string[];
    extractionMethod?: "structured_jsonld" | "html_table" | "embedded_state" | "manual_entry" | "fallback";
  };
}

export interface ProductVariant {
  id: string;
  title: string;
  sku?: string;
  color?: string;
  size?: string;
  inStock?: boolean;
  price?: number;
  currency?: string;
  imageUrl?: string;
}

export interface ProductExtractionResult {
  status: "success" | "partial" | "not_found" | "blocked" | "unsupported";
  retailer: string;
  domain: string;
  title?: string;
  brand?: string;
  category?: GarmentCategory;
  imageUrl?: string;
  description?: string;
  availableSizes?: string[];
  variants?: ProductVariant[];
  selectedVariantId?: string;
  productId?: string;
  sku?: string;
  canonicalUrl?: string;
  evidence: string[];
  warnings: string[];
}

export interface ChartExtractionResult {
  status: "found" | "not_found" | "unverified" | "manual_required";
  chart?: SizeChartData;
  sourceUrl?: string;
  sourceType: "product" | "brand" | "manual";
  verifiedAt?: string;
  warnings: string[];
}

export interface RetailerAdapter {
  key: string;
  name: string;
  domains: string[];
  supportStatus: RetailerSupportStatus;
  canHandle(url: URL): boolean;
  normalizeUrl?(url: URL): URL;
  extractProduct(html: string, url: URL): Promise<ProductExtractionResult>;
  extractSizeChart(product: ProductExtractionResult, html: string, url?: URL): Promise<ChartExtractionResult>;
}

