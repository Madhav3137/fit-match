import crypto from "crypto";
import { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { eq, and, gt } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { sessions, users } from "@/lib/db/schema";

export const SESSION_COOKIE_NAME = "fitmatch_session";
export const GUEST_COOKIE_NAME = "fitmatch_guest";
export const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const GUEST_RUN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export function generateSecureId(prefix: string): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
}

export interface SessionData {
  id: string;
  userId: string;
  expiresAt: Date;
}

export interface AuthContext {
  user: AuthenticatedUser;
  session: SessionData;
}

/**
 * Computes a deterministic HMAC-SHA-256 hash of a raw session token.
 * Incorporates SESSION_SECRET to prevent precomputation or rainbow attacks on database dumps.
 * Raw session tokens are NEVER stored in the database. Only their hashes are persisted,
 * ensuring database leaks or SQL reads cannot compromise active sessions.
 */
export function hashSessionToken(rawToken: string): string {
  const secret = process.env.SESSION_SECRET || "fitmatch_default_session_secret_2026";
  return crypto.createHmac("sha256", secret).update(rawToken).digest("hex");
}

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  // 256 bits of cryptographically secure random entropy
  const rawToken = `sess_${crypto.randomBytes(32).toString("hex")}`;
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

  const db = await getDb();
  await db.insert(sessions).values({
    id: tokenHash, // Store only the hash in database
    userId,
    expiresAt,
    createdAt: new Date(),
  });

  return { token: rawToken, expiresAt };
}

export async function deleteSession(rawToken: string): Promise<void> {
  if (!rawToken) return;
  const tokenHash = hashSessionToken(rawToken);
  const db = await getDb();
  await db.delete(sessions).where(eq(sessions.id, tokenHash));
}

export async function revokeAllUserSessions(userId: string): Promise<void> {
  if (!userId) return;
  const db = await getDb();
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

/**
 * Rotates a session token upon authentication (login/registration) to eliminate session fixation vulnerabilities.
 */
export async function rotateSession(
  oldRawToken: string | null,
  userId: string
): Promise<{ token: string; expiresAt: Date }> {
  if (oldRawToken) {
    try {
      await deleteSession(oldRawToken);
    } catch {
      // Ignore if old session is already revoked
    }
  }
  return createSession(userId);
}

export async function extractSessionToken(req?: NextRequest | Request): Promise<string | null> {
  if (req) {
    if ("cookies" in req && typeof (req as any).cookies?.get === "function") {
      const c = (req as any).cookies.get(SESSION_COOKIE_NAME);
      if (c) return typeof c === "string" ? c : c.value;
    }
    const cookieHeader = req.headers.get("cookie");
    if (cookieHeader) {
      const match = cookieHeader
        .split(";")
        .map((p) => p.trim())
        .find((p) => p.startsWith(`${SESSION_COOKIE_NAME}=`));
      if (match) {
        return decodeURIComponent(match.substring(SESSION_COOKIE_NAME.length + 1));
      }
    }
  }

  // Fallback to Next.js cookies() in server component / action context
  try {
    const cookieStore = await cookies();
    if (cookieStore && typeof (cookieStore as any).get === "function") {
      const c = (cookieStore as any).get(SESSION_COOKIE_NAME);
      if (c) return c.value;
    }
  } catch {
    // Ignore context where cookies() is not available
  }

  return null;
}

export async function getSession(req?: NextRequest | Request): Promise<AuthContext | null> {
  const rawToken = await extractSessionToken(req);
  if (!rawToken) return null;

  const tokenHash = hashSessionToken(rawToken);
  const db = await getDb();
  const now = new Date();

  const results = await db
    .select({
      sessionId: sessions.id,
      userId: sessions.userId,
      expiresAt: sessions.expiresAt,
      userEmail: users.email,
      userName: users.name,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.id, tokenHash), gt(sessions.expiresAt, now)))
    .limit(1);

  if (!results || results.length === 0) {
    return null;
  }

  const row = results[0];
  return {
    user: {
      id: row.userId,
      email: row.userEmail,
      name: row.userName,
    },
    session: {
      id: row.sessionId,
      userId: row.userId,
      expiresAt: row.expiresAt,
    },
  };
}

export function createSessionCookie(token: string, expiresAt: Date): string {
  const maxAge = Math.floor((expiresAt.getTime() - Date.now()) / 1000);
  const secureFlag = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureFlag}`;
}

export function createClearSessionCookie(): string {
  const secureFlag = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secureFlag}`;
}

export async function extractGuestToken(req?: NextRequest | Request): Promise<string | null> {
  if (req) {
    if ("cookies" in req && typeof (req as any).cookies?.get === "function") {
      const c = (req as any).cookies.get(GUEST_COOKIE_NAME);
      if (c) return typeof c === "string" ? c : c.value;
    }
    const cookieHeader = req.headers.get("cookie");
    if (cookieHeader) {
      const match = cookieHeader
        .split(";")
        .map((p) => p.trim())
        .find((p) => p.startsWith(`${GUEST_COOKIE_NAME}=`));
      if (match) {
        return decodeURIComponent(match.substring(GUEST_COOKIE_NAME.length + 1));
      }
    }
  }

  try {
    const cookieStore = await cookies();
    if (cookieStore && typeof (cookieStore as any).get === "function") {
      const c = (cookieStore as any).get(GUEST_COOKIE_NAME);
      if (c) return c.value;
    }
  } catch {
    // Ignore context where cookies() is not available
  }

  return null;
}

export function createGuestToken(): { token: string; tokenHash: string } {
  const token = `guest_${crypto.randomBytes(24).toString("hex")}`;
  return { token, tokenHash: hashSessionToken(token) };
}

export function createGuestCookie(token: string): string {
  const maxAge = Math.floor(GUEST_RUN_TTL_MS / 1000);
  const secureFlag = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${GUEST_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureFlag}`;
}
