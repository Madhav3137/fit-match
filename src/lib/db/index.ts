import path from "path";
import { drizzle as drizzlePg, NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite, PgliteDatabase } from "drizzle-orm/pglite";
import { PGlite } from "@electric-sql/pglite";
import { Pool, PoolConfig } from "pg";
import * as schema from "./schema";
import { DDL_STATEMENTS } from "./init";
import migrationJournal from "../../../drizzle/meta/_journal.json";

export type FitmatchDatabase = NodePgDatabase<typeof schema> | PgliteDatabase<typeof schema>;

export const REQUIRED_PRODUCTION_TABLES = [
  "users",
  "sessions",
  "user_profiles",
  "products",
  "product_variants",
  "size_chart_snapshots",
  "saved_analyses",
  "analysis_history",
  "analysis_runs",
] as const;

export const EXPECTED_LATEST_MIGRATION_WHEN: number = migrationJournal.entries.reduce(
  (max, entry) => (entry.when > max ? entry.when : max),
  0
);

let dbInstance: FitmatchDatabase | null = null;
let pgliteClient: PGlite | null = null;
let initPromise: Promise<void> | null = null;

/**
 * Builds a pg Pool configuration compatible with Neon serverless/PgBouncer pooled endpoints
 * as well as direct PostgreSQL connections.
 */
export function buildPostgresPoolConfig(databaseUrl: string): PoolConfig {
  let isPooledEndpoint = databaseUrl.includes("-pooler.");
  try {
    const parsed = new URL(databaseUrl);
    if (
      parsed.hostname.includes("-pooler.") ||
      parsed.searchParams.get("pgbouncer") === "true"
    ) {
      isPooledEndpoint = true;
    }
  } catch {
    // Preserve raw string handling if URL parser rejects custom socket URI
  }

  return {
    connectionString: databaseUrl,
    max: isPooledEndpoint ? 5 : 10,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 10_000,
    allowExitOnIdle: true,
    ssl: databaseUrl.includes("sslmode=disable") ? false : true,
  };
}

/**
 * Verifies in production that authoritative Drizzle migrations (/drizzle) have been applied
 * and all required tables exist. Never runs runtime DDL against PostgreSQL in production.
 */
export async function verifyProductionSchemaReady(
  queryable: Pick<Pool, "query">
): Promise<void> {
  const regResult = await queryable.query(`
    SELECT
      to_regclass('drizzle.__drizzle_migrations') AS migrations_table,
      to_regclass('public.users') AS users_table,
      to_regclass('public.sessions') AS sessions_table,
      to_regclass('public.user_profiles') AS user_profiles_table,
      to_regclass('public.products') AS products_table,
      to_regclass('public.product_variants') AS product_variants_table,
      to_regclass('public.size_chart_snapshots') AS size_chart_snapshots_table,
      to_regclass('public.saved_analyses') AS saved_analyses_table,
      to_regclass('public.analysis_history') AS analysis_history_table,
      to_regclass('public.analysis_runs') AS analysis_runs_table
  `);

  const row = regResult.rows?.[0] as Record<string, string | null> | undefined;
  if (!row || !row.migrations_table) {
    throw new Error(
      "FATAL DATABASE MIGRATION ERROR: Drizzle migration journal table (drizzle.__drizzle_migrations) is missing. " +
      'Run "npx drizzle-kit migrate" against the production database before starting the application.'
    );
  }

  const missingTables = REQUIRED_PRODUCTION_TABLES.filter((tableName) => !row[`${tableName}_table`]);
  if (missingTables.length > 0) {
    throw new Error(
      `FATAL DATABASE MIGRATION ERROR: Required production tables missing (${missingTables.join(", ")}). ` +
      'Run "npx drizzle-kit migrate" against the production database before starting the application.'
    );
  }

  if (EXPECTED_LATEST_MIGRATION_WHEN > 0) {
    const migResult = await queryable.query(
      "SELECT COALESCE(MAX(created_at::bigint), 0) AS latest_when FROM drizzle.__drizzle_migrations"
    );
    const latestApplied = Number(migResult.rows?.[0]?.latest_when ?? 0);
    if (!Number.isFinite(latestApplied) || latestApplied < EXPECTED_LATEST_MIGRATION_WHEN) {
      throw new Error(
        `FATAL DATABASE MIGRATION ERROR: Unapplied Drizzle migrations detected ` +
        `(latest applied timestamp: ${latestApplied}, required: ${EXPECTED_LATEST_MIGRATION_WHEN}). ` +
        'Run "npx drizzle-kit migrate" before serving production traffic.'
      );
    }
  }
}

export async function getDb(): Promise<FitmatchDatabase> {
  const databaseUrl = process.env.DATABASE_URL;

  // CRITICAL PRODUCTION SAFEGUARD:
  // Production must fail fast if persistent PostgreSQL configuration is missing.
  // Ephemeral PGlite must NEVER become a silent fallback in production environments.
  if (process.env.NODE_ENV === "production" && !databaseUrl) {
    throw new Error(
      "FATAL CONFIGURATION ERROR: DATABASE_URL environment variable is required in production. " +
      "FITMATCH requires a persistent PostgreSQL connection to guarantee multi-user data persistence."
    );
  }

  if (dbInstance) {
    if (initPromise) await initPromise;
    return dbInstance;
  }

  if (databaseUrl && (process.env.NODE_ENV !== "test" || process.env.TEST_USE_REAL_DB === "true")) {
    const globalObj = globalThis as unknown as {
      __fitmatch_pool__?: Pool;
      __fitmatch_pool_url__?: string;
    };

    // Re-create pool if DATABASE_URL changed (e.g. across tests), otherwise reuse across serverless calls
    if (globalObj.__fitmatch_pool__ && globalObj.__fitmatch_pool_url__ !== databaseUrl) {
      const stalePool = globalObj.__fitmatch_pool__;
      globalObj.__fitmatch_pool__ = undefined;
      void stalePool.end().catch(() => {});
    }

    let pool = globalObj.__fitmatch_pool__;
    if (!pool) {
      pool = new Pool(buildPostgresPoolConfig(databaseUrl));
      pool.on("error", () => {
        // Allow pool to recover gracefully on transient idle socket closes
      });
      globalObj.__fitmatch_pool__ = pool;
      globalObj.__fitmatch_pool_url__ = databaseUrl;
    }

    const pgDb = drizzlePg(pool, { schema });
    dbInstance = pgDb;

    if (!initPromise) {
      if (process.env.NODE_ENV === "production") {
        // Production NEVER executes automatic DDL: verify Drizzle migrations are applied
        initPromise = verifyProductionSchemaReady(pool).catch((err) => {
          initPromise = null;
          dbInstance = null;
          throw err;
        });
      } else {
        // Non-production Postgres (local dev or TEST_USE_REAL_DB) runs official Drizzle migrator
        initPromise = (async () => {
          const { migrate } = await import("drizzle-orm/node-postgres/migrator");
          await migrate(pgDb, {
            migrationsFolder: path.resolve(process.cwd(), "drizzle"),
          });
        })().catch((err) => {
          initPromise = null;
          dbInstance = null;
          throw err;
        });
      }
    }

    await initPromise;
    return dbInstance;
  }

  // Embedded PGlite engine strictly restricted to development, CI, and automated testing
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "FATAL SECURITY VIOLATION: Ephemeral PGlite must never be instantiated in a production environment."
    );
  }

  if (!pgliteClient) {
    pgliteClient = new PGlite();
    initPromise = pgliteClient.exec(DDL_STATEMENTS).then(() => {});
  }
  if (!dbInstance) {
    dbInstance = drizzlePglite(pgliteClient, { schema });
  }
  if (initPromise) {
    await initPromise;
  }
  return dbInstance;
}

export async function resetTestDb(): Promise<void> {
  dbInstance = null;
  initPromise = null;
  if (pgliteClient) {
    await pgliteClient.exec(`
      DROP SCHEMA public CASCADE;
      CREATE SCHEMA public;
    `);
    await pgliteClient.exec(DDL_STATEMENTS);
  }
}

export function _resetDbInstanceForTesting(): void {
  dbInstance = null;
  initPromise = null;
}
