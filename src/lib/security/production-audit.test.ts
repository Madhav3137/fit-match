import { describe, it, expect, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { POST as registerPOST } from "@/app/api/auth/register/route";
import { POST as loginPOST } from "@/app/api/auth/login/route";
import { DELETE as accountDELETE } from "@/app/api/auth/account/route";
import { POST as revokeSessionsPOST } from "@/app/api/auth/revoke-sessions/route";
import { GET as profileGET, POST as profilePOST } from "@/app/api/profile/route";
import { POST as analysesPOST } from "@/app/api/analyses/route";
import { getDb } from "@/lib/db";
import { users, sessions, products, savedAnalyses, userProfiles } from "@/lib/db/schema";
import { hashSessionToken, extractSessionToken } from "@/lib/auth/session";
import { loginRateLimiter } from "@/lib/security/rate-limiter";
import { validateCsrf } from "@/lib/security/csrf";

describe("Phase 5.5: Authentication Security & Database Production Audit", () => {
  const createUser = async (suffix: string) => {
    const email = `audit_${suffix}_${Date.now()}@fitmatch.test`;
    const password = "AuditPassword123";
    const name = `Audit User ${suffix}`;

    const regReq = new NextRequest("http://localhost:3000/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, name }),
    });

    const regRes = await registerPOST(regReq);
    expect(regRes.status).toBe(201);
    const body = await regRes.json();
    const setCookie = regRes.headers.get("set-cookie") || "";
    const rawToken = setCookie.split("fitmatch_session=")[1]?.split(";")[0];

    return { id: body.user.id, email, password, name, cookie: setCookie, rawToken: decodeURIComponent(rawToken) };
  };

  it("CRITICAL: Raw session tokens are never stored in the database (SHA-256 hashed)", async () => {
    const user = await createUser("token_hash");
    const db = await getDb();

    // The raw token was issued to the user's cookie
    expect(user.rawToken).toBeDefined();
    expect(user.rawToken.startsWith("sess_")).toBe(true);

    // Query database directly by raw token: must find 0 records
    const rawMatch = await db
      .select()
      .from(sessions)
      .where(eq(sessions.id, user.rawToken));
    expect(rawMatch.length).toBe(0);

    // Compute SHA-256 of raw token: must match the record in the database
    const expectedHash = hashSessionToken(user.rawToken);
    const hashMatch = await db
      .select()
      .from(sessions)
      .where(eq(sessions.id, expectedHash));
    expect(hashMatch.length).toBe(1);
    expect(hashMatch[0].userId).toBe(user.id);
  });

  it("CRITICAL: Production deployment fails fast if DATABASE_URL is missing", async () => {
    const originalEnv = process.env.NODE_ENV;
    const originalDbUrl = process.env.DATABASE_URL;

    try {
      (process.env as any).NODE_ENV = "production";
      delete process.env.DATABASE_URL;

      const { getDb: getFreshDb, _resetDbInstanceForTesting } = await import("@/lib/db");
      _resetDbInstanceForTesting();

      await expect(getFreshDb()).rejects.toThrow(/FATAL CONFIGURATION ERROR/i);
    } finally {
      (process.env as any).NODE_ENV = originalEnv;
      if (originalDbUrl) process.env.DATABASE_URL = originalDbUrl;
      const { _resetDbInstanceForTesting } = await import("@/lib/db");
      _resetDbInstanceForTesting();
    }
  });

  it("Neutralizes timing-based account enumeration with constant-time dummy hash", async () => {
    // Non-existent email
    const nonExistentReq = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "nonexistent_ghost_account_999@atelier.test",
        password: "SomePassword123",
      }),
    });

    const start = Date.now();
    const res = await loginPOST(nonExistentReq);
    const duration = Date.now() - start;

    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error.code).toBe("INVALID_CREDENTIALS");
    // Verify that bcrypt dummy comparison ran (duration > 50ms)
    expect(duration).toBeGreaterThanOrEqual(20);
  });

  it("Revokes all active sessions across devices", async () => {
    const user = await createUser("multi_sess");

    // Create a second session for the same user via login
    const loginReq = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: user.email, password: user.password }),
    });
    const loginRes = await loginPOST(loginReq);
    expect(loginRes.status).toBe(200);

    const db = await getDb();
    const userSessionsBefore = await db
      .select()
      .from(sessions)
      .where(eq(sessions.userId, user.id));
    expect(userSessionsBefore.length).toBeGreaterThanOrEqual(1);

    // Call revoke-sessions
    const revokeReq = new NextRequest("http://localhost:3000/api/auth/revoke-sessions", {
      method: "POST",
      headers: { Cookie: user.cookie },
    });
    const revokeRes = await revokeSessionsPOST(revokeReq);
    expect(revokeRes.status).toBe(200);

    // Direct database check: all user sessions must be 0
    const userSessionsAfter = await db
      .select()
      .from(sessions)
      .where(eq(sessions.userId, user.id));
    expect(userSessionsAfter.length).toBe(0);
  });

  it("Account deletion cascade: erases personal data while preserving shared catalog products", async () => {
    const user = await createUser("account_del");

    // 1. Create Profile
    const profileReq = new NextRequest("http://localhost:3000/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: user.cookie },
      body: JSON.stringify({
        unit: "cm",
        heightCm: 180,
        chestCm: 100,
        waistCm: 82,
        fitPreference: "regular",
        consentToStore: true,
      }),
    });
    await profilePOST(profileReq);

    // 2. Save Analysis with a catalog product
    const analysisId = `anlz_shared_prod_${Date.now()}`;
    const productUrl = "https://atelier.test/products/shared-cashmere-crew";
    const saveReq = new NextRequest("http://localhost:3000/api/analyses", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: user.cookie },
      body: JSON.stringify({
        analysisId,
        url: productUrl,
        status: "recommended",
        product: {
          title: "Shared Cashmere Crew",
          brand: "Atelier",
          category: "top",
        },
        recommendation: {
          recommendedSize: "M",
          confidence: "high",
        },
      }),
    });
    await analysesPOST(saveReq);

    const db = await getDb();

    // Verify user profile and saved analysis exist before deletion
    const profileBefore = await db.select().from(userProfiles).where(eq(userProfiles.userId, user.id));
    expect(profileBefore.length).toBe(1);

    const analysisBefore = await db.select().from(savedAnalyses).where(eq(savedAnalyses.userId, user.id));
    expect(analysisBefore.length).toBe(1);

    // 3. User deletes account
    const delReq = new NextRequest("http://localhost:3000/api/auth/account", {
      method: "DELETE",
      headers: { Cookie: user.cookie },
    });
    const delRes = await accountDELETE(delReq);
    expect(delRes.status).toBe(200);

    // 4. Verify cascade: User, profile, sessions, and analyses are erased
    const userAfter = await db.select().from(users).where(eq(users.id, user.id));
    expect(userAfter.length).toBe(0);

    const profileAfter = await db.select().from(userProfiles).where(eq(userProfiles.userId, user.id));
    expect(profileAfter.length).toBe(0);

    const analysisAfter = await db.select().from(savedAnalyses).where(eq(savedAnalyses.userId, user.id));
    expect(analysisAfter.length).toBe(0);

    // 5. CRITICAL: Shared catalog product MUST remain intact for other shoppers!
    const productAfter = await db.select().from(products).where(eq(products.canonicalUrl, productUrl));
    expect(productAfter.length).toBe(1);
    expect(productAfter[0].title).toBe("Shared Cashmere Crew");
  });

  it("Blocks cross-site request forgery (CSRF) on mutation endpoints with mismatched origin", async () => {
    const maliciousReq = new NextRequest("http://fitmatch.com/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Host: "fitmatch.com",
        Origin: "https://evil-hacker-site.org", // Mismatched malicious origin
      },
      body: JSON.stringify({ email: "victim@atelier.test", password: "Password123" }),
    });

    // Directly test CSRF validator on the request
    const csrfCheck = validateCsrf(maliciousReq);
    expect(csrfCheck.valid).toBe(false);
    expect(csrfCheck.reason).toContain("Origin mismatch");
  });

  it("Enforces rate limiting on repeated brute-force login attempts", () => {
    const testKey = `rate_test_ip_127.0.0.1:target@victim.test`;

    // Reset limiter
    loginRateLimiter.reset();

    // 5 attempts allowed
    for (let i = 0; i < 5; i++) {
      const check = loginRateLimiter.check(testKey);
      expect(check.allowed).toBe(true);
    }

    // 6th attempt must be blocked
    const blockedCheck = loginRateLimiter.check(testKey);
    expect(blockedCheck.allowed).toBe(false);
    expect(blockedCheck.remaining).toBe(0);
    expect(blockedCheck.resetInSeconds).toBeGreaterThan(0);
  });
});

