-- FITMATCH Migration Rollback: 0000_damp_lady_bullseye
-- Description: Reverses all tables, foreign keys, and indexes created in 0000_damp_lady_bullseye.sql.
-- Execution: Run manually or via migration manager in reverse order if migration 0000 must be rolled back.
-- CAUTION: This drops all FITMATCH relational tables and data. Run only during controlled staging rollback.

DROP TABLE IF EXISTS "saved_analyses" CASCADE;
DROP TABLE IF EXISTS "analysis_history" CASCADE;
DROP TABLE IF EXISTS "user_profiles" CASCADE;
DROP TABLE IF EXISTS "sessions" CASCADE;
DROP TABLE IF EXISTS "size_chart_snapshots" CASCADE;
DROP TABLE IF EXISTS "product_variants" CASCADE;
DROP TABLE IF EXISTS "products" CASCADE;
DROP TABLE IF EXISTS "users" CASCADE;

