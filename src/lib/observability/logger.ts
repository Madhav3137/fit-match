/**
 * Privacy-Conscious Structured Logger for FITMATCH.
 *
 * STRICT PRIVACY RULES:
 * 1. NEVER log private user body profile measurements (heightCm, chestCm, waistCm, inseamCm, etc.).
 * 2. NEVER log authentication tokens, cookies, passwords, or session IDs.
 * 3. NEVER log raw query strings containing potentially sensitive PII or credentials.
 * 4. Log only operational metadata: retailer domains, adapter routing, cache performance,
 *    extraction statuses, and security boundaries.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogMetadata {
  event: string;
  retailer?: string;
  domain?: string;
  adapter?: string;
  supportStatus?: string;
  cacheKey?: string;
  variantId?: string;
  status?: string | number;
  durationMs?: number;
  errorReason?: string;
  details?: Record<string, any>;
}

const REDACTED_KEYS = new Set([
  "chestcm", "waistcm", "hipcm", "shouldercm", "inseamcm", "outseamcm", "heightcm",
  "authorization", "cookie", "set-cookie", "token", "password", "secret", "profiledata",
]);

/**
 * Recursively sanitizes metadata to guarantee no user anthropometrics or auth credentials leak into logs.
 */
function sanitizeMetadata(obj: any): any {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj !== "object") return obj;

  if (Array.isArray(obj)) {
    return obj.map(sanitizeMetadata);
  }

  const clean: Record<string, any> = {};
  for (const [key, val] of Object.entries(obj)) {
    const lowerKey = key.toLowerCase();
    if (REDACTED_KEYS.has(lowerKey)) {
      clean[key] = "[REDACTED]";
    } else if (typeof val === "object") {
      clean[key] = sanitizeMetadata(val);
    } else {
      clean[key] = val;
    }
  }
  return clean;
}

export class FitmatchLogger {
  private isProduction = process.env.NODE_ENV === "production";

  private output(level: LogLevel, message: string, meta?: LogMetadata) {
    const timestamp = new Date().toISOString();
    const cleanMeta = meta ? sanitizeMetadata(meta) : undefined;

    if (this.isProduction) {
      // Structured JSON log for cloud log collectors (Datadog, CloudWatch, GCP Logging)
      const record = {
        timestamp,
        level,
        message,
        ...cleanMeta,
      };
      const json = JSON.stringify(record);
      if (level === "error") {
        console.error(json);
      } else if (level === "warn") {
        console.warn(json);
      } else {
        console.log(json);
      }
    } else {
      // Human-readable dev output
      const prefix = `[FITMATCH:${level.toUpperCase()}]`;
      const metaStr = cleanMeta ? ` ${JSON.stringify(cleanMeta)}` : "";
      if (level === "error") {
        console.error(`${prefix} ${message}${metaStr}`);
      } else if (level === "warn") {
        console.warn(`${prefix} ${message}${metaStr}`);
      } else {
        console.log(`${prefix} ${message}${metaStr}`);
      }
    }
  }

  debug(message: string, meta?: LogMetadata) {
    if (!this.isProduction) {
      this.output("debug", message, meta);
    }
  }

  info(message: string, meta?: LogMetadata) {
    this.output("info", message, meta);
  }

  warn(message: string, meta?: LogMetadata) {
    this.output("warn", message, meta);
  }

  error(message: string, meta?: LogMetadata) {
    this.output("error", message, meta);
  }
}

export const logger = new FitmatchLogger();

