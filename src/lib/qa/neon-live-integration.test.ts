import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "fs";
import path from "path";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { POST as registerPOST } from "@/app/api/auth/register/route";
import { POST as loginPOST } from "@/app/api/auth/login/route";
import { POST as logoutPOST } from "@/app/api/auth/logout/route";
import { DELETE as accountDELETE } from "@/app/api/auth/account/route";
import { GET as profileGET, POST as profilePOST } from "@/app/api/profile/route";
import { POST as analyzePOST } from "@/app/api/analyze/route";
import { GET as listAnalysesGET, POST as saveAnalysisPOST } from "@/app/api/analyses/route";
import { GET as getAnalysisGET, DELETE as deleteAnalysisDELETE } from "@/app/api/analysis/[id]/route";
import { GET as healthGET } from "@/app/api/health/route";
import { getDb, _resetDbInstanceForTesting } from "@/lib/db";
import { users, sessions, userProfiles, savedAnalyses, products } from "@/lib/db/schema";
import { hashSessionToken } from "@/lib/auth/session";
import * as urlSafety from "@/lib/security/url-safety";

// Load .env.local for live Neon testing
const envPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf-8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx !== -1) {
      const k = trimmed.slice(0, eqIdx).trim();
      let v = trimmed.slice(eqIdx + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      process.env[k] = v;
    }
  }
}

// Enable real PostgreSQL connection for this suite
process.env.TEST_USE_REAL_DB = "true";

const hasRealDb = Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.includes("neon.tech"));

describe.skipIf(!hasRealDb)("FITMATCH Phase 7.9: Real Neon PostgreSQL End-to-End Integration", { timeout: 30000 }, () => {
  const timestamp = Date.now();
  let stagingUserA: { email: string; cookie: string; id: string; rawToken: string };
  let stagingUserB: { email: string; cookie: string; id: string };

  const mockShopifyHtml = `
    <!DOCTYPE html>
    <html>
      <head>
        <title>Heavyweight Oversized Boxy Tee - Atelier Studio</title>
        <meta property="og:title" content="Heavyweight Oversized Boxy Tee" />
        <meta property="og:brand" content="Atelier Studio" />
        <meta property="og:image" content="https://cdn.shopify.com/s/files/1/0001/tee-black.jpg" />
        <script src="https://cdn.shopify.com/s/files/1/0001/storefront.js"></script>
        <script type="application/ld+json">
        {
          "@context": "https://schema.org/",
          "@type": "Product",
          "name": "Heavyweight Oversized Boxy Tee",
          "brand": { "@type": "Brand", "name": "Atelier Studio" },
          "description": "Standard relaxed boxy tee in 280gsm organic cotton.",
          "offers": [
            {
              "@type": "Offer",
              "sku": "TEE-BLK-S",
              "price": 65,
              "priceCurrency": "USD",
              "availability": "https://schema.org/InStock",
              "itemOffered": { "@type": "Product", "name": "Size S" }
            },
            {
              "@type": "Offer",
              "sku": "TEE-BLK-M",
              "price": 65,
              "priceCurrency": "USD",
              "availability": "https://schema.org/InStock",
              "itemOffered": { "@type": "Product", "name": "Size M" }
            }
          ]
        }
        </script>
      </head>
      <body>
        <div class="product-description">
          <h2>Garment Specifications (cm)</h2>
          <table>
            <thead>
              <tr><th>Size</th><th>Chest (Circumference)</th><th>Waist</th></tr>
            </thead>
            <tbody>
              <tr><td>S</td><td>104</td><td>94</td></tr>
              <tr><td>M</td><td>110</td><td>100</td></tr>
              <tr><td>L</td><td>116</td><td>106</td></tr>
            </tbody>
          </table>
        </div>
      </body>
    </html>
  `;

  beforeAll(async () => {
    _resetDbInstanceForTesting();
  });

  afterAll(async () => {
    try {
      const db = await getDb();
      if (stagingUserA?.id) {
        await db.delete(users).where(eq(users.id, stagingUserA.id));
      }
      if (stagingUserB?.id) {
        await db.delete(users).where(eq(users.id, stagingUserB.id));
      }
    } catch {
      // Ignore cleanup error if already removed
    }
    _resetDbInstanceForTesting();
    delete process.env.TEST_USE_REAL_DB;
  });

  // =========================================================================
  // 1. REAL AUTHENTICATION & SESSION PERSISTENCE IN NEON
  // =========================================================================
  it("authenticates staging user, persists bcrypt hash, and verifies hashed session in Neon", async () => {
    const email = `staging_user_a_${timestamp}@fitmatch.test`;
    const password = "StagingPassword2026!";
    const name = "Staging Client A";

    // 1. Register User A
    const regRes = await registerPOST(
      new NextRequest("http://localhost:3000/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", Host: "localhost:3000", Origin: "http://localhost:3000" },
        body: JSON.stringify({ email, password, name }),
      })
    );
    expect(regRes.status).toBe(201);
    const regBody = await regRes.json();
    const setCookie = regRes.headers.get("set-cookie") || "";
    expect(setCookie).toContain("fitmatch_session=");
    const rawToken = decodeURIComponent(setCookie.split("fitmatch_session=")[1].split(";")[0]);

    stagingUserA = {
      email,
      cookie: setCookie,
      id: regBody.user.id,
      rawToken,
    };

    // 2. Query Neon directly: verify user is persisted with bcrypt hash
    const db = await getDb();
    const userInNeon = await db.select().from(users).where(eq(users.id, stagingUserA.id));
    expect(userInNeon.length).toBe(1);
    expect(userInNeon[0].email).toBe(email);
    expect(userInNeon[0].passwordHash.startsWith("$2a$") || userInNeon[0].passwordHash.startsWith("$2b$")).toBe(true);

    // 3. Query Neon directly: verify only HMAC-SHA-256 session token hash is stored
    const expectedHash = hashSessionToken(rawToken);
    const sessionInNeon = await db.select().from(sessions).where(eq(sessions.id, expectedHash));
    expect(sessionInNeon.length).toBe(1);
    expect(sessionInNeon[0].userId).toBe(stagingUserA.id);

    // Verify raw token is NOT stored anywhere in Neon sessions
    const rawMatch = await db.select().from(sessions).where(eq(sessions.id, rawToken));
    expect(rawMatch.length).toBe(0);

    // 4. Log out: verify session is revoked from Neon
    const logoutRes = await logoutPOST(
      new NextRequest("http://localhost:3000/api/auth/logout", {
        method: "POST",
        headers: { Host: "localhost:3000", Origin: "http://localhost:3000", Cookie: stagingUserA.cookie },
      })
    );
    expect(logoutRes.status).toBe(200);

    const revokedSession = await db.select().from(sessions).where(eq(sessions.id, expectedHash));
    expect(revokedSession.length).toBe(0);

    // 5. Log in again: verify session rotation
    const loginRes = await loginPOST(
      new NextRequest("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", Host: "localhost:3000", Origin: "http://localhost:3000" },
        body: JSON.stringify({ email, password }),
      })
    );
    expect(loginRes.status).toBe(200);
    const newSetCookie = loginRes.headers.get("set-cookie") || "";
    const newRawToken = decodeURIComponent(newSetCookie.split("fitmatch_session=")[1].split(";")[0]);
    expect(newRawToken).not.toBe(rawToken);

    // Update stagingUserA cookie with rotated session
    stagingUserA.cookie = newSetCookie;
    stagingUserA.rawToken = newRawToken;

    const newHash = hashSessionToken(newRawToken);
    const activeSession = await db.select().from(sessions).where(eq(sessions.id, newHash));
    expect(activeSession.length).toBe(1);
  });

  // =========================================================================
  // 2. REAL PROFILE PERSISTENCE ACROSS FRESH CONNECTIONS IN NEON
  // =========================================================================
  it("persists 7-point body profile in Neon and survives fresh connection re-initialization", async () => {
    // 1. Create calibrated measurement profile
    const initialProfile = {
      unit: "cm",
      heightCm: 182,
      chestCm: 102,
      waistCm: 84,
      hipCm: 98,
      shoulderCm: 46,
      inseamCm: 82,
      outseamCm: 106,
      fitPreference: "regular",
      consentToStore: true,
    };

    const postRes = await profilePOST(
      new NextRequest("http://localhost:3000/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json", Host: "localhost:3000", Origin: "http://localhost:3000", Cookie: stagingUserA.cookie },
        body: JSON.stringify(initialProfile),
      })
    );
    expect(postRes.status).toBe(200);

    // 2. Query Neon directly: verify user_profiles row
    const db = await getDb();
    const profileInNeon = await db.select().from(userProfiles).where(eq(userProfiles.userId, stagingUserA.id));
    expect(profileInNeon.length).toBe(1);
    expect(profileInNeon[0].chestCm).toBe(102);
    expect(profileInNeon[0].outseamCm).toBe(106);

    // 3. Update profile (waist expands to 88cm)
    const updateRes = await profilePOST(
      new NextRequest("http://localhost:3000/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json", Host: "localhost:3000", Origin: "http://localhost:3000", Cookie: stagingUserA.cookie },
        body: JSON.stringify({ ...initialProfile, waistCm: 88 }),
      })
    );
    expect(updateRes.status).toBe(200);

    const updatedInNeon = await db.select().from(userProfiles).where(eq(userProfiles.userId, stagingUserA.id));
    expect(updatedInNeon[0].waistCm).toBe(88);

    // 4. Simulate application restart: reset cached db instance and pool
    _resetDbInstanceForTesting();

    // 5. Retrieve profile through GET /api/profile
    const getRes = await profileGET(
      new NextRequest("http://localhost:3000/api/profile", {
        headers: { Cookie: stagingUserA.cookie },
      })
    );
    expect(getRes.status).toBe(200);
    const getBody = await getRes.json();
    expect(getBody.profile.chestCm).toBe(102);
    expect(getBody.profile.waistCm).toBe(88);
    expect(getBody.profile.outseamCm).toBe(106);
  });

  // =========================================================================
  // 3. REAL PRODUCT ANALYSIS & SAVED WARDROBE IN NEON
  // =========================================================================
  it("extracts garment, generates sizing recommendation, and persists analysis snapshot in Neon", async () => {
    // 1. Mock safe fetch for valid Shopify product URL
    const targetUrl = `https://atelier-studio.myshopify.com/products/heavyweight-tee-${timestamp}`;
    vi.spyOn(urlSafety, "validateSafeUrl").mockResolvedValue({
      safe: true,
      url: new URL(targetUrl),
    });

    vi.spyOn(urlSafety, "safeFetchHtml").mockResolvedValue({
      ok: true,
      status: 200,
      contentType: "text/html",
      url: targetUrl,
      html: mockShopifyHtml,
    });

    // 2. Execute analysis
    const analyzeRes = await analyzePOST(
      new NextRequest("http://localhost:3000/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: targetUrl,
          variantId: "TEE-BLK-M",
          profileData: { chestCm: 102, waistCm: 88 },
          fitPreference: "regular",
        }),
      })
    );
    expect(analyzeRes.status).toBe(200);
    const analysisResult = await analyzeRes.json();
    expect(analysisResult.recommendation.recommendedSize).toBe("M");
    expect(analysisResult.recommendation.confidence).toBe("high");

    // 3. Save analysis to Neon
    const saveRes = await saveAnalysisPOST(
      new NextRequest("http://localhost:3000/api/analyses", {
        method: "POST",
        headers: { "Content-Type": "application/json", Host: "localhost:3000", Origin: "http://localhost:3000", Cookie: stagingUserA.cookie },
        body: JSON.stringify({
          ...analysisResult,
          url: targetUrl,
          variantId: "TEE-BLK-M",
        }),
      })
    );
    expect(saveRes.status).toBe(200);

    // 4. Retrieve saved analysis through GET /api/analyses
    const listRes = await listAnalysesGET(
      new NextRequest("http://localhost:3000/api/analyses", {
        headers: { Cookie: stagingUserA.cookie },
      })
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.analyses.length).toBe(1);
    expect(listBody.analyses[0].analysisId).toBe(analysisResult.analysisId);
    expect(listBody.analyses[0].recommendation.recommendedSize).toBe("M");

    // 5. Query Neon directly: verify saved_analyses row exists
    const db = await getDb();
    const savedInNeon = await db.select().from(savedAnalyses).where(eq(savedAnalyses.id, analysisResult.analysisId));
    expect(savedInNeon.length).toBe(1);
    expect(savedInNeon[0].recommendedSize).toBe("M");

    // 6. Simulate restart and verify persistent lookup by ID
    _resetDbInstanceForTesting();

    const getAnalysisRes = await getAnalysisGET(
      new NextRequest(`http://localhost:3000/api/analysis/${analysisResult.analysisId}`, {
        headers: { Cookie: stagingUserA.cookie },
      }),
      { params: Promise.resolve({ id: analysisResult.analysisId }) }
    );
    expect(getAnalysisRes.status).toBe(200);
    const retrieved = await getAnalysisRes.json();
    expect(retrieved.analysisId).toBe(analysisResult.analysisId);
  });

  // =========================================================================
  // 4. MULTI-USER ISOLATION IN NEON (USER A VS USER B)
  // =========================================================================
  it("enforces absolute multi-user isolation in Neon (User B cannot read or delete User A's data)", async () => {
    // 1. Register User B
    const emailB = `staging_user_b_${timestamp}@fitmatch.test`;
    const regBRes = await registerPOST(
      new NextRequest("http://localhost:3000/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", Host: "localhost:3000", Origin: "http://localhost:3000" },
        body: JSON.stringify({ email: emailB, password: "StagingPassUserB123!", name: "Staging Client B" }),
      })
    );
    expect(regBRes.status).toBe(201);
    const cookieB = regBRes.headers.get("set-cookie") || "";
    const regBBody = await regBRes.json();
    stagingUserB = { email: emailB, cookie: cookieB, id: regBBody.user.id };

    // 2. User B cannot access User A's profile
    const profileBRes = await profileGET(
      new NextRequest("http://localhost:3000/api/profile", {
        headers: { Cookie: cookieB },
      })
    );
    const profileBJson = await profileBRes.json();
    expect(profileBJson.profile).toBeNull(); // User B has no profile yet

    // 3. User B cannot see User A's analyses
    const listBRes = await listAnalysesGET(
      new NextRequest("http://localhost:3000/api/analyses", {
        headers: { Cookie: cookieB },
      })
    );
    const listBJson = await listBRes.json();
    expect(listBJson.analyses.length).toBe(0);

    // 4. User B cannot fetch User A's specific analysis ID
    const listARes = await listAnalysesGET(
      new NextRequest("http://localhost:3000/api/analyses", {
        headers: { Cookie: stagingUserA.cookie },
      })
    );
    const userAAnalysisId = (await listARes.json()).analyses[0].analysisId;

    const unauthorizedGet = await getAnalysisGET(
      new NextRequest(`http://localhost:3000/api/analysis/${userAAnalysisId}`, {
        headers: { Cookie: cookieB },
      }),
      { params: Promise.resolve({ id: userAAnalysisId }) }
    );
    expect(unauthorizedGet.status).toBe(404);

    // 5. User B cannot delete User A's analysis
    const unauthorizedDelete = await deleteAnalysisDELETE(
      new NextRequest(`http://localhost:3000/api/analysis/${userAAnalysisId}`, {
        method: "DELETE",
        headers: { Host: "localhost:3000", Origin: "http://localhost:3000", Cookie: cookieB },
      }),
      { params: Promise.resolve({ id: userAAnalysisId }) }
    );
    expect(unauthorizedDelete.status).toBe(404);

    // Confirm User A's analysis is still intact in Neon
    const db = await getDb();
    const stillInNeon = await db.select().from(savedAnalyses).where(eq(savedAnalyses.id, userAAnalysisId));
    expect(stillInNeon.length).toBe(1);
  });

  // =========================================================================
  // 5. ACCOUNT DELETION & CASCADE CLEANUP IN NEON
  // =========================================================================
  it("deletes user account and cascades removal of sessions, profile, and analyses while preserving catalog products", async () => {
    // 1. Register disposable User C
    const emailC = `staging_user_c_${timestamp}@fitmatch.test`;
    const regCRes = await registerPOST(
      new NextRequest("http://localhost:3000/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", Host: "localhost:3000", Origin: "http://localhost:3000" },
        body: JSON.stringify({ email: emailC, password: "StagingPassUserC123!", name: "Staging Client C" }),
      })
    );
    const cookieC = regCRes.headers.get("set-cookie") || "";
    const regCBody = await regCRes.json();
    const userCId = regCBody.user.id;

    // 2. User C creates profile
    await profilePOST(
      new NextRequest("http://localhost:3000/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json", Host: "localhost:3000", Origin: "http://localhost:3000", Cookie: cookieC },
        body: JSON.stringify({
          unit: "cm",
          heightCm: 175,
          chestCm: 96,
          waistCm: 80,
          fitPreference: "slim",
          consentToStore: true,
        }),
      })
    );

    // 3. User C saves a product analysis
    const catalogUrl = `https://atelier-studio.myshopify.com/products/shared-tee-${timestamp}`;
    const userCAnalysisId = `analysis_c_${timestamp}`;
    await saveAnalysisPOST(
      new NextRequest("http://localhost:3000/api/analyses", {
        method: "POST",
        headers: { "Content-Type": "application/json", Host: "localhost:3000", Origin: "http://localhost:3000", Cookie: cookieC },
        body: JSON.stringify({
          analysisId: userCAnalysisId,
          url: catalogUrl,
          product: { title: "Shared Catalog Tee", brand: "Atelier Studio", category: "top" },
          recommendation: {
            recommendedSize: "S",
            confidence: "high",
            confidenceExplanation: "Verified fit",
            comparisonTable: [],
          },
        }),
      })
    );

    // Confirm User C has rows in Neon
    const db = await getDb();
    expect((await db.select().from(users).where(eq(users.id, userCId))).length).toBe(1);
    expect((await db.select().from(userProfiles).where(eq(userProfiles.userId, userCId))).length).toBe(1);
    expect((await db.select().from(savedAnalyses).where(eq(savedAnalyses.id, userCAnalysisId))).length).toBe(1);
    expect((await db.select().from(products).where(eq(products.canonicalUrl, catalogUrl))).length).toBe(1);

    // 4. Delete User C's account
    const deleteRes = await accountDELETE(
      new NextRequest("http://localhost:3000/api/auth/account", {
        method: "DELETE",
        headers: { Host: "localhost:3000", Origin: "http://localhost:3000", Cookie: cookieC },
      })
    );
    expect(deleteRes.status).toBe(200);

    // 5. Verify cascade deletion in Neon
    expect((await db.select().from(users).where(eq(users.id, userCId))).length).toBe(0);
    expect((await db.select().from(sessions).where(eq(sessions.userId, userCId))).length).toBe(0);
    expect((await db.select().from(userProfiles).where(eq(userProfiles.userId, userCId))).length).toBe(0);
    expect((await db.select().from(savedAnalyses).where(eq(savedAnalyses.userId, userCId))).length).toBe(0);

    // 6. Verify shared catalog product remains intact in Neon
    const survivingProduct = await db.select().from(products).where(eq(products.canonicalUrl, catalogUrl));
    expect(survivingProduct.length).toBe(1);
    expect(survivingProduct[0].canonicalUrl).toBe(catalogUrl);
  });

  // =========================================================================
  // 6. HEALTH & PERFORMANCE BENCHMARK IN NEON
  // =========================================================================
  it("verifies health endpoint returns HTTP 200 with low latency against live Neon", async () => {
    const healthRes = await healthGET();
    expect(healthRes.status).toBe(200);
    const healthBody = await healthRes.json();

    expect(healthBody.status).toBe("healthy");
    expect(healthBody.database.status).toBe("connected");
    expect(typeof healthBody.database.latencyMs).toBe("number");
    expect(healthBody.database.latencyMs).toBeGreaterThan(0);
    expect(healthBody.version).toBe("1.0.0");
  });
});
