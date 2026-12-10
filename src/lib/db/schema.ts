import {
  pgTable,
  text,
  timestamp,
  boolean,
  real,
  numeric,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

// 1. Users
export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("users_email_idx").on(table.email),
  ]
);

// 2. User Sessions
export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("sessions_user_id_idx").on(table.userId),
    index("sessions_expires_at_idx").on(table.expiresAt),
  ]
);

// 3. User Anthropometric Profiles (One authoritative profile per user)
export const userProfiles = pgTable(
  "user_profiles",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    unit: text("unit").notNull().default("cm"), // "cm" | "in"
    heightCm: real("height_cm").notNull(),
    chestCm: real("chest_cm").notNull(),
    waistCm: real("waist_cm").notNull(),
    hipCm: real("hip_cm"),
    shoulderCm: real("shoulder_cm"),
    inseamCm: real("inseam_cm"),
    outseamCm: real("outseam_cm"),
    fitPreference: text("fit_preference").notNull().default("regular"), // "slim" | "regular" | "relaxed"
    consent: boolean("consent").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("user_profiles_user_id_idx").on(table.userId),
  ]
);

// 4. Products (Avoids duplicates across users)
export const products = pgTable(
  "products",
  {
    id: text("id").primaryKey(),
    canonicalUrl: text("canonical_url").notNull().unique(),
    brand: text("brand").notNull(),
    title: text("title").notNull(),
    category: text("category").notNull(), // "top" | "trousers" | "outerwear" | "dress" | "other"
    imageUrl: text("image_url"),
    currency: text("currency"),
    price: numeric("price", { precision: 10, scale: 2 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("products_canonical_url_idx").on(table.canonicalUrl),
  ]
);

// 5. Product Variants
export const productVariants = pgTable(
  "product_variants",
  {
    id: text("id").primaryKey(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    retailerVariantId: text("retailer_variant_id").notNull(),
    sku: text("sku"),
    title: text("title").notNull(),
    size: text("size"),
    color: text("color"),
    available: boolean("available").default(true),
    imageUrl: text("image_url"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("product_variants_product_id_idx").on(table.productId),
    index("product_variants_lookup_idx").on(table.productId, table.retailerVariantId),
  ]
);

// 6. Size Chart Snapshots (Immutable snapshot of extracted or manual charts)
export const sizeChartSnapshots = pgTable(
  "size_chart_snapshots",
  {
    id: text("id").primaryKey(),
    productId: text("product_id").references(() => products.id, { onDelete: "set null" }),
    chartType: text("chart_type").notNull(), // "body_ranges" | "garment_measures"
    category: text("category").notNull(),
    unit: text("unit").notNull().default("cm"),
    originalUnit: text("original_unit").default("cm"),
    sourceType: text("source_type").notNull(), // "product_specific" | "brand_table" | "manual" | "generic_estimate"
    extractionMethod: text("extraction_method"), // "shopify_cdn" | "html_table" | "manual_entry" | ...
    isVerified: boolean("is_verified").default(false).notNull(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    rawChartData: jsonb("raw_chart_data").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("size_chart_snapshots_product_id_idx").on(table.productId),
  ]
);

// 7. Saved Analyses (User-saved analyses / wardrobe items)
export const savedAnalyses = pgTable(
  "saved_analyses",
  {
    id: text("id").primaryKey(), // e.g. "anlz_..."
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    productId: text("product_id").references(() => products.id, { onDelete: "set null" }),
    productVariantId: text("product_variant_id").references(() => productVariants.id, { onDelete: "set null" }),
    chartSnapshotId: text("chart_snapshot_id").references(() => sizeChartSnapshots.id, { onDelete: "restrict" }),
    status: text("status").notNull(), // "recommended" | "no_match" | "insufficient_data"
    recommendedSize: text("recommended_size"),
    confidence: text("confidence"), // "high" | "medium" | "low"
    confidenceExplanation: text("confidence_explanation"),
    isVerified: boolean("is_verified").default(false).notNull(),
    comparisonMatrix: jsonb("comparison_matrix"),
    coverage: jsonb("coverage"),
    warnings: jsonb("warnings"),
    productSnapshot: jsonb("product_snapshot").notNull(),
    profileSnapshot: jsonb("profile_snapshot").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("saved_analyses_user_id_idx").on(table.userId),
    index("saved_analyses_user_created_idx").on(table.userId, table.createdAt),
    index("saved_analyses_user_product_idx").on(table.userId, table.productId),
  ]
);

// 8. Analysis History (Immutable audit log of all analyses run by a user)
export const analysisHistory = pgTable(
  "analysis_history",
  {
    id: text("id").primaryKey(), // e.g. "hist_..."
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    analysisId: text("analysis_id").notNull(),
    productId: text("product_id").references(() => products.id, { onDelete: "set null" }),
    status: text("status").notNull(),
    recommendedSize: text("recommended_size"),
    confidence: text("confidence"),
    snapshot: jsonb("snapshot").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("analysis_history_user_id_idx").on(table.userId),
    index("analysis_history_analysis_id_idx").on(table.analysisId),
    index("analysis_history_user_created_idx").on(table.userId, table.createdAt),
  ]
);

// 9. Persistent Analysis Runs (Both authenticated & guest ephemeral analysis retrieval across instances)
export const analysisRuns = pgTable(
  "analysis_runs",
  {
    id: text("id").primaryKey(), // e.g. "anlz_..."
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    guestTokenHash: text("guest_token_hash"),
    status: text("status").notNull(),
    payload: jsonb("payload").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("analysis_runs_user_id_idx").on(table.userId),
    index("analysis_runs_guest_hash_idx").on(table.guestTokenHash),
    index("analysis_runs_expires_at_idx").on(table.expiresAt),
  ]
);

