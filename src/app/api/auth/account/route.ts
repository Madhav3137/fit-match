import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getSession, createClearSessionCookie } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { validateCsrf } from "@/lib/security/csrf";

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
        { error: { code: "UNAUTHORIZED", message: "Authentication required to delete account." } },
        { status: 401 }
      );
    }

    const db = await getDb();
    // Cascade delete on users table automatically removes:
    // - sessions
    // - user_profiles
    // - saved_analyses
    // - analysis_history
    // Products and variants remain intact in the shared catalog (set null or unlinked)
    await db.delete(users).where(eq(users.id, session.user.id));

    const response = NextResponse.json(
      { success: true, message: "Account and associated personal sizing data successfully erased." },
      { status: 200 }
    );

    response.headers.set("Set-Cookie", createClearSessionCookie());
    return response;
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to delete account." } },
      { status: 500 }
    );
  }
}

