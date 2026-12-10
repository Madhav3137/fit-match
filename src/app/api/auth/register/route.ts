import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import crypto from "crypto";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { hashPassword, validatePasswordStrength } from "@/lib/auth/password";
import {
  rotateSession,
  extractSessionToken,
  createSessionCookie,
} from "@/lib/auth/session";
import { registerRateLimiter, getClientIp } from "@/lib/security/rate-limiter";
import { validateCsrf } from "@/lib/security/csrf";
import { parseJsonBodyWithLimit } from "@/lib/security/request-body";

const RegisterSchema = z.object({
  email: z.string().email("A valid email address is required.").toLowerCase().trim(),
  password: z.string().min(8, "Password must be at least 8 characters long."),
  name: z.string().min(1, "Name is required.").trim(),
});

export async function POST(req: NextRequest) {
  try {
    // 1. CSRF Check
    const csrf = validateCsrf(req);
    if (!csrf.valid) {
      return NextResponse.json(
        { error: { code: "CSRF_FAILED", message: csrf.reason || "Cross-site request forgery check failed." } },
        { status: 403 }
      );
    }

    // 2. Payload size check & JSON parsing
    const bodyResult = await parseJsonBodyWithLimit(req, 20 * 1024);
    if (!bodyResult.ok) {
      return NextResponse.json(
        { error: { code: bodyResult.code, message: bodyResult.message } },
        { status: bodyResult.status }
      );
    }

    // 3. Rate limiting
    const clientIp = getClientIp(req);
    const rateCheck = registerRateLimiter.check(clientIp);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: {
            code: "TOO_MANY_REQUESTS",
            message: `Too many registration attempts. Please try again in ${rateCheck.resetInSeconds} seconds.`,
          },
        },
        {
          status: 429,
          headers: { "Retry-After": String(rateCheck.resetInSeconds) },
        }
      );
    }

    const parsed = RegisterSchema.safeParse(bodyResult.data);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_INPUT",
            message: "Validation failed.",
            details: parsed.error.flatten(),
          },
        },
        { status: 400 }
      );
    }

    const { email, password, name } = parsed.data;

    const strength = validatePasswordStrength(password);
    if (!strength.isValid) {
      return NextResponse.json(
        { error: { code: "WEAK_PASSWORD", message: strength.error || "Password is not strong enough." } },
        { status: 400 }
      );
    }

    const db = await getDb();

    // Check existing email
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existing.length > 0) {
      return NextResponse.json(
        { error: { code: "EMAIL_EXISTS", message: "An account with this email address already exists." } },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(password);
    const userId = `usr_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;

    await db.insert(users).values({
      id: userId,
      email,
      name,
      passwordHash,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const oldToken = await extractSessionToken(req);
    const { token, expiresAt } = await rotateSession(oldToken, userId);
    const cookieHeader = createSessionCookie(token, expiresAt);

    const response = NextResponse.json(
      {
        user: { id: userId, email, name },
        message: "Registration successful.",
      },
      { status: 201 }
    );

    response.headers.set("Set-Cookie", cookieHeader);
    return response;
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to complete registration." } },
      { status: 500 }
    );
  }
}
