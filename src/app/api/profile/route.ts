import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { MeasurementProfileSchema } from "@/lib/validation/profile-schema";
import { getSession, generateSecureId } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { userProfiles } from "@/lib/db/schema";
import { validateCsrf } from "@/lib/security/csrf";
import { parseJsonBodyWithLimit } from "@/lib/security/request-body";

export async function GET(req: NextRequest) {
  try {
    const session = await getSession(req);
    if (!session) {
      return NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Authentication required to access profile." } },
        { status: 401 }
      );
    }

    const db = await getDb();
    const records = await db
      .select()
      .from(userProfiles)
      .where(eq(userProfiles.userId, session.user.id))
      .limit(1);

    if (records.length === 0) {
      return NextResponse.json({ profile: null }, { status: 200 });
    }

    const row = records[0];
    const profile = {
      id: row.id,
      name: row.name,
      unit: row.unit,
      heightCm: row.heightCm,
      chestCm: row.chestCm,
      waistCm: row.waistCm,
      hipCm: row.hipCm ?? undefined,
      shoulderCm: row.shoulderCm ?? undefined,
      inseamCm: row.inseamCm ?? undefined,
      outseamCm: row.outseamCm ?? undefined,
      fitPreference: row.fitPreference as "slim" | "regular" | "relaxed",
      consent: row.consent,
      consentToStore: row.consent,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };

    return NextResponse.json({ profile }, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to retrieve profile." } },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const csrf = validateCsrf(req);
    if (!csrf.valid) {
      return NextResponse.json(
        { error: { code: "CSRF_FAILED", message: csrf.reason || "Cross-site request forgery check failed." } },
        { status: 403 }
      );
    }

    const session = await getSession(req);
    if (!session) {
      return NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Authentication required to update profile." } },
        { status: 401 }
      );
    }

    const bodyResult = await parseJsonBodyWithLimit(req, 100 * 1024);
    if (!bodyResult.ok) {
      return NextResponse.json(
        { error: { code: bodyResult.code, message: bodyResult.message } },
        { status: bodyResult.status }
      );
    }

    const parseResult = MeasurementProfileSchema.safeParse(bodyResult.data);

    if (!parseResult.success) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_MEASUREMENTS",
            message: "Validation failed for supplied measurements.",
            details: parseResult.error.flatten(),
          },
        },
        { status: 400 }
      );
    }

    const validatedData = parseResult.data;
    const db = await getDb();

    // Check if user already has a profile
    const existingProfiles = await db
      .select()
      .from(userProfiles)
      .where(eq(userProfiles.userId, session.user.id))
      .limit(1);

    const now = new Date();
    let record: any;

    if (existingProfiles.length > 0) {
      const existing = existingProfiles[0];
      const profileId = existing.id;

      await db
        .update(userProfiles)
        .set({
          name: validatedData.name !== undefined ? validatedData.name : existing.name,
          unit: validatedData.unit !== undefined ? validatedData.unit : existing.unit,
          heightCm: validatedData.heightCm !== undefined ? validatedData.heightCm : existing.heightCm,
          chestCm: validatedData.chestCm !== undefined ? validatedData.chestCm : existing.chestCm,
          waistCm: validatedData.waistCm !== undefined ? validatedData.waistCm : existing.waistCm,
          hipCm: validatedData.hipCm !== undefined ? validatedData.hipCm : existing.hipCm,
          shoulderCm: validatedData.shoulderCm !== undefined ? validatedData.shoulderCm : existing.shoulderCm,
          inseamCm: validatedData.inseamCm !== undefined ? validatedData.inseamCm : existing.inseamCm,
          outseamCm: validatedData.outseamCm !== undefined ? validatedData.outseamCm : existing.outseamCm,
          fitPreference: validatedData.fitPreference !== undefined ? validatedData.fitPreference : existing.fitPreference,
          consent: validatedData.consentToStore !== undefined ? validatedData.consentToStore : existing.consent,
          updatedAt: now,
        })
        .where(eq(userProfiles.userId, session.user.id));

      record = {
        id: profileId,
        name: validatedData.name ?? existing.name,
        unit: validatedData.unit ?? existing.unit,
        heightCm: validatedData.heightCm ?? existing.heightCm,
        chestCm: validatedData.chestCm ?? existing.chestCm,
        waistCm: validatedData.waistCm ?? existing.waistCm,
        hipCm: validatedData.hipCm ?? existing.hipCm,
        shoulderCm: validatedData.shoulderCm ?? existing.shoulderCm,
        inseamCm: validatedData.inseamCm ?? existing.inseamCm,
        outseamCm: validatedData.outseamCm ?? existing.outseamCm,
        fitPreference: validatedData.fitPreference ?? existing.fitPreference,
        consent: validatedData.consentToStore ?? existing.consent,
        consentToStore: validatedData.consentToStore ?? existing.consent,
        createdAt: existing.createdAt.toISOString(),
        updatedAt: now.toISOString(),
      };
    } else {
      const profileId = generateSecureId("prof");

      await db.insert(userProfiles).values({
        id: profileId,
        userId: session.user.id,
        name: validatedData.name || session.user.name || "Default Profile",
        unit: validatedData.unit || "cm",
        heightCm: validatedData.heightCm,
        chestCm: validatedData.chestCm,
        waistCm: validatedData.waistCm,
        hipCm: validatedData.hipCm ?? null,
        shoulderCm: validatedData.shoulderCm ?? null,
        inseamCm: validatedData.inseamCm ?? null,
        outseamCm: validatedData.outseamCm ?? null,
        fitPreference: validatedData.fitPreference || "regular",
        consent: validatedData.consentToStore ?? false,
        createdAt: now,
        updatedAt: now,
      });

      record = {
        ...validatedData,
        id: profileId,
        consent: validatedData.consentToStore ?? false,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      };
    }

    return NextResponse.json({ profile: record }, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to process profile data." } },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const csrf = validateCsrf(req);
    if (!csrf.valid) {
      return NextResponse.json(
        { error: { code: "CSRF_FAILED", message: csrf.reason || "Cross-site request forgery check failed." } },
        { status: 403 }
      );
    }

    const session = await getSession(req);
    if (!session) {
      return NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Authentication required to delete profile." } },
        { status: 401 }
      );
    }

    const db = await getDb();
    await db.delete(userProfiles).where(eq(userProfiles.userId, session.user.id));

    return NextResponse.json({ success: true, message: "Profile successfully deleted." }, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to delete profile." } },
      { status: 500 }
    );
  }
}
