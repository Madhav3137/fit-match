import { NextRequest, NextResponse } from "next/server";
import { extractSessionToken, deleteSession, createClearSessionCookie } from "@/lib/auth/session";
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

    const token = await extractSessionToken(req);
    if (token) {
      await deleteSession(token);
    }

    const response = NextResponse.json(
      { success: true, message: "Logged out successfully." },
      { status: 200 }
    );

    response.headers.set("Set-Cookie", createClearSessionCookie());
    return response;
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to log out." } },
      { status: 500 }
    );
  }
}

