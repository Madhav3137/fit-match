import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import { POST as registerPOST } from "@/app/api/auth/register/route";
import { POST as importPOST } from "@/app/api/migration/import/route";
import { GET as profileGET } from "@/app/api/profile/route";
import { GET as analysesGET } from "@/app/api/analyses/route";

describe("Phase 5: Local Storage to Database Migration", () => {
  const createAuthedUser = async () => {
    const email = `migrate_${Date.now()}_${Math.random().toString(36).substring(2, 6)}@fitmatch.test`;
    const regReq = new NextRequest("http://localhost:3000/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        password: "Password123",
        name: "Migration Tester",
      }),
    });
    const regRes = await registerPOST(regReq);
    expect(regRes.status).toBe(201);
    return regRes.headers.get("set-cookie") || "";
  };

  it("blocks unauthenticated migration requests with 401 Unauthorized", async () => {
    const unauthReq = new NextRequest("http://localhost:3000/api/migration/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ analyses: [] }),
    });

    const res = await importPOST(unauthReq);
    expect(res.status).toBe(401);
  });

  it("successfully imports local profile and saved analyses into user account", async () => {
    const cookie = await createAuthedUser();

    const localProfile = {
      unit: "cm",
      heightCm: 178,
      chestCm: 99,
      waistCm: 81,
      fitPreference: "regular",
      consentToStore: true,
    };

    const analysisId = `anlz_mig_${Date.now()}`;
    const localAnalyses = [
      {
        analysisId,
        url: "https://shop.atelier.test/products/denim-jacket",
        status: "recommended",
        product: {
          title: "Raw Denim Jacket",
          brand: "Atelier Raw",
          category: "outerwear",
        },
        recommendation: {
          status: "recommended",
          recommendedSize: "M",
          confidence: "high",
          isVerified: false,
        },
      },
    ];

    const importReq = new NextRequest("http://localhost:3000/api/migration/import", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ profile: localProfile, analyses: localAnalyses }),
    });

    const importRes = await importPOST(importReq);
    expect(importRes.status).toBe(200);
    const importBody = await importRes.json();
    expect(importBody.profileImported).toBe(true);
    expect(importBody.importedAnalysesCount).toBe(1);

    // Verify profile is now authoritative in database
    const profileReq = new NextRequest("http://localhost:3000/api/profile", {
      headers: { Cookie: cookie },
    });
    const profileRes = await profileGET(profileReq);
    const profileData = await profileRes.json();
    expect(profileData.profile.chestCm).toBe(99);

    // Verify analysis is now in saved wardrobe in database
    const analysesReq = new NextRequest("http://localhost:3000/api/analyses", {
      headers: { Cookie: cookie },
    });
    const analysesRes = await analysesGET(analysesReq);
    const analysesData = await analysesRes.json();
    expect(analysesData.analyses.length).toBe(1);
    expect(analysesData.analyses[0].analysisId).toBe(analysisId);
  });

  it("prevents duplicate analysis imports on re-migration", async () => {
    const cookie = await createAuthedUser();
    const analysisId = `anlz_repeat_${Date.now()}`;

    const localAnalyses = [
      {
        analysisId,
        status: "recommended",
        product: { title: "Linen Shirt", brand: "Acme", category: "top" },
        recommendation: { recommendedSize: "S" },
      },
    ];

    // First import
    const req1 = new NextRequest("http://localhost:3000/api/migration/import", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ analyses: localAnalyses }),
    });
    const res1 = await importPOST(req1);
    const body1 = await res1.json();
    expect(body1.importedAnalysesCount).toBe(1);

    // Second import with identical analysisId
    const req2 = new NextRequest("http://localhost:3000/api/migration/import", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ analyses: localAnalyses }),
    });
    const res2 = await importPOST(req2);
    const body2 = await res2.json();
    expect(body2.importedAnalysesCount).toBe(0);
    expect(body2.skippedCount).toBe(1);
  });

  it("strips forged verification status during migration", async () => {
    const cookie = await createAuthedUser();

    // Malicious payload attempting to claim verified status without verified provenance
    const forgedAnalysis = [
      {
        analysisId: `anlz_forged_${Date.now()}`,
        status: "recommended",
        product: { title: "Forged Suit", brand: "Fake", category: "top" },
        chart: {
          provenance: { sourceType: "manual" }, // Manual entry can NEVER be verified!
        },
        recommendation: {
          recommendedSize: "40R",
          isVerified: true, // FORGED
        },
      },
    ];

    const req = new NextRequest("http://localhost:3000/api/migration/import", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ analyses: forgedAnalysis }),
    });
    const res = await importPOST(req);
    expect(res.status).toBe(200);

    // Verify in database that isVerified was stripped to false
    const listReq = new NextRequest("http://localhost:3000/api/analyses", {
      headers: { Cookie: cookie },
    });
    const listRes = await analysesGET(listReq);
    const data = await listRes.json();
    expect(data.analyses[0].recommendation.isVerified).toBe(false);
  });
});

