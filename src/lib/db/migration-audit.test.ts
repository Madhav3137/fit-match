import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import {
  buildPostgresPoolConfig,
  verifyProductionSchemaReady,
  EXPECTED_LATEST_MIGRATION_WHEN,
  REQUIRED_PRODUCTION_TABLES,
  getDb,
  _resetDbInstanceForTesting,
} from "./index";
import migrationJournal from "../../../drizzle/meta/_journal.json";
import { GET as healthGET } from "@/app/api/health/route";

describe("Production Database & Drizzle Migration Audit", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    _resetDbInstanceForTesting();
  });

  describe("1. Drizzle Migration Ordering, Idempotency & Data Preservation", () => {
    it("maintains strictly ordered non-destructive SQL migrations matching _journal.json", () => {
      expect(migrationJournal.entries.length).toBeGreaterThanOrEqual(2);

      let prevWhen = 0;
      for (const entry of migrationJournal.entries) {
        expect(entry.when).toBeGreaterThan(prevWhen);
        prevWhen = entry.when;

        const sqlPath = path.resolve(process.cwd(), "drizzle", `${entry.tag}.sql`);
        expect(fs.existsSync(sqlPath)).toBe(true);

        const sqlContent = fs.readFileSync(sqlPath, "utf-8");
        expect(sqlContent.trim().length).toBeGreaterThan(0);
        // Migrations must never drop or truncate user data tables implicitly
        expect(sqlContent).not.toMatch(/\b(DROP\s+TABLE|TRUNCATE)\b/i);
      }

      expect(EXPECTED_LATEST_MIGRATION_WHEN).toBe(
        migrationJournal.entries[migrationJournal.entries.length - 1].when
      );
    });

    it("applies all Drizzle migrations cleanly and preserves existing user rows across re-runs", async () => {
      const client = new PGlite();
      const db = drizzlePglite(client);

      await migratePglite(db, {
        migrationsFolder: path.resolve(process.cwd(), "drizzle"),
      });

      // Seed existing user + analysis_runs row
      await client.exec(`
        INSERT INTO "users" ("id", "email", "password_hash", "name")
        VALUES ('usr_mig_1', 'mig@fitmatch.test', 'hash', 'Migration Owner');
        INSERT INTO "analysis_runs" ("id", "user_id", "status", "payload", "expires_at")
        VALUES ('anlz_mig_1', 'usr_mig_1', 'completed', '{"ok":true}'::jsonb, NOW() + INTERVAL '1 day');
      `);

      // Re-run migration 0001 SQL directly to verify idempotency and non-destruction
      const m0001 = fs.readFileSync(
        path.resolve(process.cwd(), "drizzle", "0001_gray_emma_frost.sql"),
        "utf-8"
      );
      for (const stmt of m0001.split("--> statement-breakpoint")) {
        if (stmt.trim()) {
          await client.exec(stmt);
        }
      }

      const userCheck = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM "users" WHERE "id" = 'usr_mig_1'`
      );
      const runCheck = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM "analysis_runs" WHERE "id" = 'anlz_mig_1'`
      );
      expect(userCheck.rows[0].count).toBe("1");
      expect(runCheck.rows[0].count).toBe("1");

      // Verify all indexes on analysis_runs were created
      const idxResult = await client.query<{ indexname: string }>(
        `SELECT indexname FROM pg_indexes WHERE tablename = 'analysis_runs'`
      );
      const idxNames = idxResult.rows.map((r) => r.indexname);
      expect(idxNames).toContain("analysis_runs_user_id_idx");
      expect(idxNames).toContain("analysis_runs_guest_hash_idx");
      expect(idxNames).toContain("analysis_runs_expires_at_idx");
    });
  });

  describe("2. Production Fail-Safe Migration Verification (Zero Runtime DDL)", () => {
    it("fails fast in production if drizzle.__drizzle_migrations is missing and executes zero DDL", async () => {
      const executedSql: string[] = [];
      const mockPool = {
        query: vi.fn(async (sql: string) => {
          executedSql.push(sql);
          return {
            rows: [
              {
                migrations_table: null,
                users_table: null,
                sessions_table: null,
                user_profiles_table: null,
                products_table: null,
                product_variants_table: null,
                size_chart_snapshots_table: null,
                saved_analyses_table: null,
                analysis_history_table: null,
                analysis_runs_table: null,
              },
            ],
          };
        }),
      };

      await expect(verifyProductionSchemaReady(mockPool as any)).rejects.toThrow(
        /FATAL DATABASE MIGRATION ERROR.*__drizzle_migrations/i
      );

      for (const sql of executedSql) {
        expect(sql).not.toMatch(/\b(CREATE|ALTER|DROP|INSERT)\b/i);
      }
    });

    it("fails fast in production when migrations are behind (0001 unapplied)", async () => {
      const olderWhen = migrationJournal.entries[0].when;
      const allTablesPresent: Record<string, string> = {
        migrations_table: "drizzle.__drizzle_migrations",
      };
      for (const tbl of REQUIRED_PRODUCTION_TABLES) {
        allTablesPresent[`${tbl}_table`] = `public.${tbl}`;
      }

      const mockPool = {
        query: vi.fn(async (sql: string) => {
          if (sql.includes("to_regclass")) {
            return { rows: [allTablesPresent] };
          }
          return { rows: [{ latest_when: String(olderWhen) }] };
        }),
      };

      await expect(verifyProductionSchemaReady(mockPool as any)).rejects.toThrow(
        /Unapplied Drizzle migrations detected/i
      );
    });

    it("fails fast in production when a required table is missing even if journal exists", async () => {
      const row: Record<string, string | null> = {
        migrations_table: "drizzle.__drizzle_migrations",
      };
      for (const tbl of REQUIRED_PRODUCTION_TABLES) {
        row[`${tbl}_table`] = tbl === "analysis_runs" ? null : `public.${tbl}`;
      }

      const mockPool = {
        query: vi.fn(async () => ({ rows: [row] })),
      };

      await expect(verifyProductionSchemaReady(mockPool as any)).rejects.toThrow(
        /Required production tables missing.*analysis_runs/i
      );
    });

    it("succeeds cleanly in production when all tables and latest migration are present", async () => {
      const allTablesPresent: Record<string, string> = {
        migrations_table: "drizzle.__drizzle_migrations",
      };
      for (const tbl of REQUIRED_PRODUCTION_TABLES) {
        allTablesPresent[`${tbl}_table`] = `public.${tbl}`;
      }

      const executedSql: string[] = [];
      const mockPool = {
        query: vi.fn(async (sql: string) => {
          executedSql.push(sql);
          if (sql.includes("to_regclass")) {
            return { rows: [allTablesPresent] };
          }
          return { rows: [{ latest_when: String(EXPECTED_LATEST_MIGRATION_WHEN) }] };
        }),
      };

      await expect(verifyProductionSchemaReady(mockPool as any)).resolves.toBeUndefined();
      expect(executedSql.every((s) => !/\b(CREATE|ALTER|DROP|INSERT)\b/i.test(s))).toBe(true);
    });

    it("causes /api/health to return 503 with sanitized message in production when migrations are unapplied", async () => {
      const originalNodeEnv = process.env.NODE_ENV;
      const originalDbUrl = process.env.DATABASE_URL;
      const globalObj = globalThis as unknown as {
        __fitmatch_pool__?: any;
        __fitmatch_pool_url__?: string;
      };
      const prevPool = globalObj.__fitmatch_pool__;
      const prevUrl = globalObj.__fitmatch_pool_url__;

      try {
        (process.env as any).NODE_ENV = "production";
        process.env.DATABASE_URL = "postgresql://user:pass@ep-test-pooler.us-east-1.aws.neon.tech:5432/fitmatch?sslmode=require";
        _resetDbInstanceForTesting();

        // Inject mock pool already bound to this URL whose migrations journal is empty
        globalObj.__fitmatch_pool_url__ = process.env.DATABASE_URL;
        globalObj.__fitmatch_pool__ = {
          query: vi.fn(async () => ({
            rows: [{ migrations_table: null }],
          })),
          end: vi.fn(async () => {}),
        };

        await expect(getDb()).rejects.toThrow(/FATAL DATABASE MIGRATION ERROR/i);

        const res = await healthGET();
        expect(res.status).toBe(503);
        const body = await res.json();
        expect(body.status).toBe("unhealthy");
        expect(body.database.status).toBe("disconnected");
        expect(body.database.error).toBe("Database connectivity check failed.");
      } finally {
        (process.env as any).NODE_ENV = originalNodeEnv;
        if (originalDbUrl === undefined) {
          delete process.env.DATABASE_URL;
        } else {
          process.env.DATABASE_URL = originalDbUrl;
        }
        globalObj.__fitmatch_pool__ = prevPool;
        globalObj.__fitmatch_pool_url__ = prevUrl;
        _resetDbInstanceForTesting();
      }
    });
  });

  describe("3. Neon Pooled Connection Compatibility", () => {
    it("configures serverless-safe PgBouncer pool bounds for Neon pooler endpoints", () => {
      const config = buildPostgresPoolConfig(
        "postgresql://user:pass@ep-cool-mode-123-pooler.ap-southeast-1.aws.neon.tech:5432/neondb?sslmode=require"
      );
      expect(config.max).toBe(5);
      expect(config.idleTimeoutMillis).toBe(20_000);
      expect(config.connectionTimeoutMillis).toBe(10_000);
      expect(config.allowExitOnIdle).toBe(true);
      expect(config.ssl).toBe(true);
    });

    it("supports pgbouncer=true parameter and local sslmode=disable cleanly", () => {
      const pooled = buildPostgresPoolConfig(
        "postgresql://user:pass@db.example.com:6543/app?pgbouncer=true&sslmode=require"
      );
      expect(pooled.max).toBe(5);
      expect(pooled.ssl).toBe(true);

      const local = buildPostgresPoolConfig("postgresql://postgres:postgres@127.0.0.1:5432/app?sslmode=disable");
      expect(local.max).toBe(10);
      expect(local.ssl).toBe(false);
    });
  });
});
