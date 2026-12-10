import { NextRequest, NextResponse } from "next/server";
import { getSession, revokeAllUserSessions, createClearSessionCookie } from "@/lib/auth/session";
import { validateCsrf } from "@/lib/security/csrf";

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
        { error: { code: "UNAUTHORIZED", message: "Authentication required to revoke sessions." } },
        { status: 401 }
      );
    }

    await revokeAllUserSessions(session.user.id);

    const response = NextResponse.json(
      { success: true, message: "All active sessions revoked across all devices." },
      { status: 200 }
    );

    response.headers.set("Set-Cookie", createClearSessionCookie());
    return response;
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to revoke sessions." } },
      { status: 500 }
    );
  }
}

