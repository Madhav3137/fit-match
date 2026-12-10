import { NextRequest } from "next/server";

export interface CsrfCheckResult {
  valid: boolean;
  reason?: string;
}

/**
 * Validates request origin against the host to mitigate Cross-Site Request Forgery (CSRF).
 * Applies strictly to state-mutating HTTP methods (POST, PUT, DELETE, PATCH).
 */
export function validateCsrf(req: NextRequest): CsrfCheckResult {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return { valid: true };
  }

  const host = req.headers.get("host");
  const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0].trim();
  const allowedHosts = new Set([host, forwardedHost].filter(Boolean) as string[]);
  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");

  // If explicit Origin header is present, strictly validate it against host / forwarded-host
  if (origin) {
    try {
      const originUrl = new URL(origin);
      if (allowedHosts.size > 0 && !allowedHosts.has(originUrl.host)) {
        return {
          valid: false,
          reason: `Origin mismatch: request origin '${originUrl.host}' does not match host '${host || forwardedHost}'.`,
        };
      }
      return { valid: true };
    } catch {
      return { valid: false, reason: "Malformed Origin header." };
    }
  }

  // If explicit Referer header is present, strictly validate it against host / forwarded-host
  if (referer) {
    try {
      const refererUrl = new URL(referer);
      if (allowedHosts.size > 0 && !allowedHosts.has(refererUrl.host)) {
        return {
          valid: false,
          reason: `Referer mismatch: referer host '${refererUrl.host}' does not match host '${host || forwardedHost}'.`,
        };
      }
      return { valid: true };
    } catch {
      return { valid: false, reason: "Malformed Referer header." };
    }
  }

  // In test environments without origin/referer, allow local test runners
  if (process.env.NODE_ENV === "test") {
    return { valid: true };
  }

  // If both origin and referer are absent in a browser mutation request:
  // Strictly allow only if custom JSON header was sent without browser navigation
  const contentType = req.headers.get("content-type");
  if (contentType && contentType.includes("application/json")) {
    return { valid: true };
  }

  return {
    valid: false,
    reason: "Missing origin or referer header on state-changing request.",
  };
}
