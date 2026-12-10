CREATE TABLE "analysis_history" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"analysis_id" text NOT NULL,
	"product_id" text,
	"status" text NOT NULL,
	"recommended_size" text,
	"confidence" text,
	"snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_variants" (
	"id" text PRIMARY KEY NOT NULL,
	"product_id" text NOT NULL,
	"retailer_variant_id" text NOT NULL,
	"sku" text,
	"title" text NOT NULL,
	"size" text,
	"color" text,
	"available" boolean DEFAULT true,
	"image_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" text PRIMARY KEY NOT NULL,
	"canonical_url" text NOT NULL,
	"brand" text NOT NULL,
	"title" text NOT NULL,
	"category" text NOT NULL,
	"image_url" text,
	"currency" text,
	"price" numeric(10, 2),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "products_canonical_url_unique" UNIQUE("canonical_url")
);
--> statement-breakpoint
CREATE TABLE "saved_analyses" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"product_id" text,
	"product_variant_id" text,
	"chart_snapshot_id" text,
	"status" text NOT NULL,
	"recommended_size" text,
	"confidence" text,
	"confidence_explanation" text,
	"is_verified" boolean DEFAULT false NOT NULL,
	"comparison_matrix" jsonb,
	"coverage" jsonb,
	"warnings" jsonb,
	"product_snapshot" jsonb NOT NULL,
	"profile_snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "size_chart_snapshots" (
	"id" text PRIMARY KEY NOT NULL,
	"product_id" text,
	"chart_type" text NOT NULL,
	"category" text NOT NULL,
	"unit" text DEFAULT 'cm' NOT NULL,
	"original_unit" text DEFAULT 'cm',
	"source_type" text NOT NULL,
	"extraction_method" text,
	"is_verified" boolean DEFAULT false NOT NULL,
	"verified_at" timestamp with time zone,
	"raw_chart_data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_profiles" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"unit" text DEFAULT 'cm' NOT NULL,
	"height_cm" real NOT NULL,
	"chest_cm" real NOT NULL,
	"waist_cm" real NOT NULL,
	"hip_cm" real,
	"shoulder_cm" real,
	"inseam_cm" real,
	"outseam_cm" real,
	"fit_preference" text DEFAULT 'regular' NOT NULL,
	"consent" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_profiles_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "analysis_history" ADD CONSTRAINT "analysis_history_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "analysis_history" ADD CONSTRAINT "analysis_history_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_analyses" ADD CONSTRAINT "saved_analyses_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_analyses" ADD CONSTRAINT "saved_analyses_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_analyses" ADD CONSTRAINT "saved_analyses_product_variant_id_product_variants_id_fk" FOREIGN KEY ("product_variant_id") REFERENCES "public"."product_variants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_analyses" ADD CONSTRAINT "saved_analyses_chart_snapshot_id_size_chart_snapshots_id_fk" FOREIGN KEY ("chart_snapshot_id") REFERENCES "public"."size_chart_snapshots"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "size_chart_snapshots" ADD CONSTRAINT "size_chart_snapshots_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_profiles" ADD CONSTRAINT "user_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "analysis_history_user_id_idx" ON "analysis_history" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "analysis_history_analysis_id_idx" ON "analysis_history" USING btree ("analysis_id");--> statement-breakpoint
CREATE INDEX "analysis_history_user_created_idx" ON "analysis_history" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "product_variants_product_id_idx" ON "product_variants" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "product_variants_lookup_idx" ON "product_variants" USING btree ("product_id","retailer_variant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "products_canonical_url_idx" ON "products" USING btree ("canonical_url");--> statement-breakpoint
CREATE INDEX "saved_analyses_user_id_idx" ON "saved_analyses" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "saved_analyses_user_created_idx" ON "saved_analyses" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "saved_analyses_user_product_idx" ON "saved_analyses" USING btree ("user_id","product_id");--> statement-breakpoint
CREATE INDEX "sessions_user_id_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_expires_at_idx" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "size_chart_snapshots_product_id_idx" ON "size_chart_snapshots" USING btree ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "user_profiles_user_id_idx" ON "user_profiles" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_idx" ON "users" USING btree ("email");