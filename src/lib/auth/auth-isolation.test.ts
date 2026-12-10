import { describe, it, expect, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST as registerPOST } from "@/app/api/auth/register/route";
import { POST as loginPOST } from "@/app/api/auth/login/route";
import { POST as logoutPOST } from "@/app/api/auth/logout/route";
import { GET as sessionGET } from "@/app/api/auth/session/route";
import { GET as profileGET, POST as profilePOST, DELETE as profileDELETE } from "@/app/api/profile/route";
import { GET as analysesGET, POST as analysesPOST } from "@/app/api/analyses/route";
import { GET as analysisGET, DELETE as analysisDELETE } from "@/app/api/analysis/[id]/route";

describe("Phase 5: Authentication & Multi-User Data Isolation", () => {
  const createUser = async (suffix: string) => {
    const email = `user_${suffix}_${Date.now()}@fitmatch.test`;
    const password = "StrongPassword123";
    const name = `Test User ${suffix}`;

    const regReq = new NextRequest("http://localhost:3000/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, name }),
    });

    const regRes = await registerPOST(regReq);
    expect(regRes.status).toBe(201);
    const setCookie = regRes.headers.get("set-cookie") || "";

    return { email, password, name, cookie: setCookie };
  };

  it("registers a new user and sets a secure session cookie", async () => {
    const user = await createUser("reg_test");
    expect(user.cookie).toContain("fitmatch_session=");
    expect(user.cookie).toContain("HttpOnly");
  });

  it("rejects duplicate email registration with 409 Conflict", async () => {
    const user = await createUser("dup_test");

    const dupReq = new NextRequest("http://localhost:3000/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: user.email,
        password: "AnotherPassword123",
        name: "Duplicate User",
      }),
    });

    const dupRes = await registerPOST(dupReq);
    expect(dupRes.status).toBe(409);
    const body = await dupRes.json();
    expect(body.error.code).toBe("EMAIL_EXISTS");
  });

  it("authenticates via login endpoint and returns valid session", async () => {
    const user = await createUser("login_test");

    const loginReq = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: user.email, password: user.password }),
    });

    const loginRes = await loginPOST(loginReq);
    expect(loginRes.status).toBe(200);
    const body = await loginRes.json();
    expect(body.user.email).toBe(user.email);
    expect(loginRes.headers.get("set-cookie")).toContain("fitmatch_session=");
  });

  it("rejects login with invalid credentials with 401 Unauthorized", async () => {
    const user = await createUser("bad_pwd");

    const badReq = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: user.email, password: "WrongPassword999" }),
    });

    const badRes = await loginPOST(badReq);
    expect(badRes.status).toBe(401);
  });

  it("logs out and clears the session cookie", async () => {
    const user = await createUser("logout_test");

    const logoutReq = new NextRequest("http://localhost:3000/api/auth/logout", {
      method: "POST",
      headers: { Cookie: user.cookie },
    });

    const logoutRes = await logoutPOST(logoutReq);
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it("blocks unauthenticated access to /api/profile with 401 Unauthorized", async () => {
    const unauthReq = new NextRequest("http://localhost:3000/api/profile", {
      method: "GET",
    });

    const res = await profileGET(unauthReq);
    expect(res.status).toBe(401);
  });

  it("guarantees profile isolation: User A cannot read User B's profile", async () => {
    const userA = await createUser("user_a");
    const userB = await createUser("user_b");

    // User A sets profile
    const profileReqA = new NextRequest("http://localhost:3000/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: userA.cookie },
      body: JSON.stringify({
        unit: "cm",
        heightCm: 185,
        chestCm: 104,
        waistCm: 86,
        fitPreference: "regular",
        consentToStore: true,
      }),
    });
    const resA = await profilePOST(profileReqA);
    expect(resA.status).toBe(200);

    // User B sets different profile
    const profileReqB = new NextRequest("http://localhost:3000/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: userB.cookie },
      body: JSON.stringify({
        unit: "cm",
        heightCm: 165,
        chestCm: 90,
        waistCm: 72,
        fitPreference: "slim",
        consentToStore: true,
      }),
    });
    const resB = await profilePOST(profileReqB);
    expect(resB.status).toBe(200);

    // User A reads profile: must strictly be User A's data
    const readA = new NextRequest("http://localhost:3000/api/profile", {
      headers: { Cookie: userA.cookie },
    });
    const readResA = await profileGET(readA);
    const bodyA = await readResA.json();
    expect(bodyA.profile.chestCm).toBe(104);
    expect(bodyA.profile.heightCm).toBe(185);

    // User B reads profile: must strictly be User B's data
    const readB = new NextRequest("http://localhost:3000/api/profile", {
      headers: { Cookie: userB.cookie },
    });
    const readResB = await profileGET(readB);
    const bodyB = await readResB.json();
    expect(bodyB.profile.chestCm).toBe(90);
    expect(bodyB.profile.heightCm).toBe(165);
  });

  it("guarantees analysis isolation: User A cannot read or delete User B's saved analysis", async () => {
    const userA = await createUser("wardrobe_a");
    const userB = await createUser("wardrobe_b");

    const analysisIdA = `anlz_usrA_${Date.now()}`;

    // User A saves an analysis
    const saveReqA = new NextRequest("http://localhost:3000/api/analyses", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: userA.cookie },
      body: JSON.stringify({
        analysisId: analysisIdA,
        status: "recommended",
        url: "https://atelier-studio.myshopify.com/products/exclusive-coat",
        product: {
          title: "Exclusive Coat",
          brand: "Atelier",
          category: "outerwear",
        },
        recommendation: {
          status: "recommended",
          recommendedSize: "L",
          confidence: "high",
        },
      }),
    });
    const saveResA = await analysesPOST(saveReqA);
    expect(saveResA.status).toBe(200);

    // User B attempts to read User A's analysis: must return 404 Not Found without leaking
    const stealReadReq = new NextRequest(`http://localhost:3000/api/analysis/${analysisIdA}`, {
      headers: { Cookie: userB.cookie },
    });
    const stealReadRes = await analysisGET(stealReadReq, { params: Promise.resolve({ id: analysisIdA }) });
    expect(stealReadRes.status).toBe(404);

    // User B attempts to delete User A's analysis: must return 404
    const stealDeleteReq = new NextRequest(`http://localhost:3000/api/analysis/${analysisIdA}`, {
      headers: { Cookie: userB.cookie },
    });
    const stealDeleteRes = await analysisDELETE(stealDeleteReq, { params: Promise.resolve({ id: analysisIdA }) });
    expect(stealDeleteRes.status).toBe(404);

    // User A can still read their own analysis
    const legitReadReq = new NextRequest(`http://localhost:3000/api/analysis/${analysisIdA}`, {
      headers: { Cookie: userA.cookie },
    });
    const legitReadRes = await analysisGET(legitReadReq, { params: Promise.resolve({ id: analysisIdA }) });
    expect(legitReadRes.status).toBe(200);
    const legitBody = await legitReadRes.json();
    expect(legitBody.analysisId).toBe(analysisIdA);
  });
});

