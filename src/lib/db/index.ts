import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite, PgliteDatabase } from "drizzle-orm/pglite";
import { NodePgDatabase } from "drizzle-orm/node-postgres";
import { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";
import * as schema from "./schema";
import { DDL_STATEMENTS } from "./init";

export type FitmatchDatabase = NodePgDatabase<typeof schema> | PgliteDatabase<typeof schema>;

let dbInstance: FitmatchDatabase | null = null;
let pgliteClient: PGlite | null = null;
let initPromise: Promise<void> | null = null;

export async function getDb(): Promise<FitmatchDatabase> {
  const databaseUrl = process.env.DATABASE_URL;

  // CRITICAL PRODUCTION SAFEGUARD:
  // A production deployment must fail fast if persistent PostgreSQL configuration is missing.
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
    // Re-use connection pool in serverless environments via globalThis
    const globalObj = globalThis as unknown as { __fitmatch_pool__?: Pool };
    let pool = globalObj.__fitmatch_pool__;

    if (!pool) {
      pool = new Pool({
        connectionString: databaseUrl,
        max: 10,
        ssl: databaseUrl.includes("sslmode=disable")
          ? false
          : true,
      });
      globalObj.__fitmatch_pool__ = pool;
    }

    if (!dbInstance) {
      dbInstance = drizzlePg(pool, { schema });
    }
    if (!initPromise) {
      initPromise = pool
        .query(DDL_STATEMENTS)
        .then(() => {})
        .catch((err) => {
          initPromise = null;
          dbInstance = null;
          throw err;
        });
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
