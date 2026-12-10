-- FITMATCH Migration Rollback: 0001_gray_emma_frost
-- Description: Reverses the analysis_runs table and indexes added in migration 0001.
-- CAUTION: Dropping analysis_runs deletes active ephemeral/guest analysis runs.

DROP TABLE IF EXISTS "analysis_runs" CASCADE;
