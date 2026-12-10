/**
 * Schema bootstrap statements strictly for ephemeral in-memory PGlite in local
 * development and unit tests (when DATABASE_URL is not configured).
 * NEVER executed against PostgreSQL in production; Drizzle migrations under /drizzle
 * are the single authoritative schema mechanism for PostgreSQL.
 */
export const DDL_STATEMENTS = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'cm',
  height_cm REAL NOT NULL,
  chest_cm REAL NOT NULL,
  waist_cm REAL NOT NULL,
  hip_cm REAL,
  shoulder_cm REAL,
  inseam_cm REAL,
  outseam_cm REAL,
  fit_preference TEXT NOT NULL DEFAULT 'regular',
  consent BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  canonical_url TEXT NOT NULL UNIQUE,
  brand TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  image_url TEXT,
  currency TEXT,
  price NUMERIC(10, 2),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS product_variants (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  retailer_variant_id TEXT NOT NULL,
  sku TEXT,
  title TEXT NOT NULL,
  size TEXT,
  color TEXT,
  available BOOLEAN DEFAULT TRUE,
  image_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS size_chart_snapshots (
  id TEXT PRIMARY KEY,
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  chart_type TEXT NOT NULL,
  category TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'cm',
  original_unit TEXT DEFAULT 'cm',
  source_type TEXT NOT NULL,
  extraction_method TEXT,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  verified_at TIMESTAMPTZ,
  raw_chart_data JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS saved_analyses (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  product_variant_id TEXT REFERENCES product_variants(id) ON DELETE SET NULL,
  chart_snapshot_id TEXT REFERENCES size_chart_snapshots(id) ON DELETE RESTRICT,
  status TEXT NOT NULL,
  recommended_size TEXT,
  confidence TEXT,
  confidence_explanation TEXT,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  comparison_matrix JSONB,
  coverage JSONB,
  warnings JSONB,
  product_snapshot JSONB NOT NULL,
  profile_snapshot JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS analysis_history (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  analysis_id TEXT NOT NULL,
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  status TEXT NOT NULL,
  recommended_size TEXT,
  confidence TEXT,
  snapshot JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS product_variants_product_id_idx ON product_variants(product_id);
CREATE INDEX IF NOT EXISTS product_variants_lookup_idx ON product_variants(product_id, retailer_variant_id);
CREATE INDEX IF NOT EXISTS size_chart_snapshots_product_id_idx ON size_chart_snapshots(product_id);
CREATE INDEX IF NOT EXISTS saved_analyses_user_id_idx ON saved_analyses(user_id);
CREATE INDEX IF NOT EXISTS saved_analyses_user_created_idx ON saved_analyses(user_id, created_at);
CREATE INDEX IF NOT EXISTS saved_analyses_user_product_idx ON saved_analyses(user_id, product_id);
CREATE INDEX IF NOT EXISTS analysis_history_user_id_idx ON analysis_history(user_id);
CREATE INDEX IF NOT EXISTS analysis_history_analysis_id_idx ON analysis_history(analysis_id);
CREATE INDEX IF NOT EXISTS analysis_history_user_created_idx ON analysis_history(user_id, created_at);

CREATE TABLE IF NOT EXISTS analysis_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  guest_token_hash TEXT,
  status TEXT NOT NULL,
  payload JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS analysis_runs_user_id_idx ON analysis_runs(user_id);
CREATE INDEX IF NOT EXISTS analysis_runs_guest_hash_idx ON analysis_runs(guest_token_hash);
CREATE INDEX IF NOT EXISTS analysis_runs_expires_at_idx ON analysis_runs(expires_at);
`;

