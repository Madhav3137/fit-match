import { NextRequest } from "next/server";

export type JsonBodyResult<T = any> =
  | { ok: true; data: T }
  | { ok: false; status: number; code: string; message: string };

/**
 * Safely reads a request JSON body while enforcing a strict maximum byte size
 * regardless of whether Content-Length is supplied or omitted (chunked encoding).
 */
export async function parseJsonBodyWithLimit<T = any>(
  req: NextRequest | Request,
  maxBytes: number = 100 * 1024
): Promise<JsonBodyResult<T>> {
  const contentLength = req.headers.get("content-length");
  if (contentLength) {
    const declared = parseInt(contentLength, 10);
    if (!Number.isNaN(declared) && declared > maxBytes) {
      return {
        ok: false,
        status: 413,
        code: "PAYLOAD_TOO_LARGE",
        message: `Request payload exceeds size limit (${Math.round(maxBytes / 1024)}KB).`,
      };
    }
  }

  let rawText: string;
  try {
    rawText = await req.text();
  } catch {
    return {
      ok: false,
      status: 400,
      code: "INVALID_REQUEST_BODY",
      message: "Failed to read request body.",
    };
  }

  if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
    return {
      ok: false,
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
      message: `Request payload exceeds size limit (${Math.round(maxBytes / 1024)}KB).`,
    };
  }

  if (!rawText.trim()) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_JSON",
      message: "Request body cannot be empty.",
    };
  }

  try {
    const data = JSON.parse(rawText) as T;
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      status: 400,
      code: "INVALID_JSON",
      message: "Malformed JSON request payload.",
    };
  }
}
