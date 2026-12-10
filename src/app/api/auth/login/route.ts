import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { verifyPassword } from "@/lib/auth/password";
import {
  rotateSession,
  extractSessionToken,
  createSessionCookie,
} from "@/lib/auth/session";
import { loginRateLimiter, getClientIp } from "@/lib/security/rate-limiter";
import { validateCsrf } from "@/lib/security/csrf";
import { parseJsonBodyWithLimit } from "@/lib/security/request-body";

// Pre-computed constant-cost dummy hash used to neutralize timing-based user enumeration attacks
const DUMMY_BCRYPT_HASH = "$2a$12$e80MvXj0b3zFpP9hM6WzEuLwYd6t9sU4.nS2x8P8MhJ1d5g2q3nK.";

const LoginSchema = z.object({
  email: z.string().email("A valid email address is required.").toLowerCase().trim(),
  password: z.string().min(1, "Password is required."),
});

export async function POST(req: NextRequest) {
  try {
    // 1. CSRF Validation
    const csrf = validateCsrf(req);
    if (!csrf.valid) {
      return NextResponse.json(
        { error: { code: "CSRF_FAILED", message: csrf.reason || "Cross-site request forgery check failed." } },
        { status: 403 }
      );
    }

    // 2. Request Payload Limit & JSON Parsing
    const bodyResult = await parseJsonBodyWithLimit(req, 20 * 1024);
    if (!bodyResult.ok) {
      return NextResponse.json(
        { error: { code: bodyResult.code, message: bodyResult.message } },
        { status: bodyResult.status }
      );
    }

    const parsed = LoginSchema.safeParse(bodyResult.data);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_CREDENTIALS",
            message: "Invalid email or password.",
          },
        },
        { status: 400 }
      );
    }

    const { email, password } = parsed.data;

    // 3. Brute-Force Rate Limiting
    const clientIp = getClientIp(req);
    const rateLimitKey = `${clientIp}:${email}`;
    const rateCheck = loginRateLimiter.check(rateLimitKey);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: {
            code: "TOO_MANY_REQUESTS",
            message: `Too many failed login attempts. Please try again in ${rateCheck.resetInSeconds} seconds.`,
          },
        },
        {
          status: 429,
          headers: { "Retry-After": String(rateCheck.resetInSeconds) },
        }
      );
    }

    const db = await getDb();

    const existingUsers = await db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        passwordHash: users.passwordHash,
      })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    // Timing-attack neutralization: execute bcrypt comparison even if account is not found
    if (existingUsers.length === 0) {
      await verifyPassword(password, DUMMY_BCRYPT_HASH);
      return NextResponse.json(
        { error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password." } },
        { status: 401 }
      );
    }

    const user = existingUsers[0];
    const passwordMatch = await verifyPassword(password, user.passwordHash);

    if (!passwordMatch) {
      return NextResponse.json(
        { error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password." } },
        { status: 401 }
      );
    }

    // 4. Session Rotation (Revoke existing session to prevent session fixation)
    const oldToken = await extractSessionToken(req);
    const { token, expiresAt } = await rotateSession(oldToken, user.id);
    const cookieHeader = createSessionCookie(token, expiresAt);

    const response = NextResponse.json(
      {
        user: { id: user.id, email: user.email, name: user.name },
        message: "Login successful.",
      },
      { status: 200 }
    );

    response.headers.set("Set-Cookie", cookieHeader);
    return response;
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to process login." } },
      { status: 500 }
    );
  }
}
