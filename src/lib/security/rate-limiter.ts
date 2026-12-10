import { NextRequest } from "next/server";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetInSeconds: number;
}

export interface IRateLimiter {
  check(key: string): Promise<RateLimitResult> | RateLimitResult;
  reset?(): Promise<void> | void;
}

interface RateLimitRecord {
  timestamps: number[];
}

/**
 * In-process sliding-window rate limiter.
 * NOTE: Operates in memory per-process. In horizontally auto-scaled serverless environments,
 * request counts are tracked locally per worker instance. For globally synchronized rate limiting
 * across multi-region serverless nodes, wire an IRateLimiter adapter backed by Upstash Redis or PostgreSQL.
 */
export class SlidingWindowRateLimiter implements IRateLimiter {
  private windowMs: number;
  private maxRequests: number;
  private store: Map<string, RateLimitRecord>;

  constructor(windowMs: number, maxRequests: number) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;
    this.store = new Map();
  }

  public check(key: string): { allowed: boolean; remaining: number; resetInSeconds: number } {
    // In test environment, allow unless explicitly testing rate limits
    if (process.env.NODE_ENV === "test" && !key.startsWith("rate_test_")) {
      return { allowed: true, remaining: this.maxRequests, resetInSeconds: 0 };
    }

    const now = Date.now();
    const windowStart = now - this.windowMs;

    let record = this.store.get(key);
    if (!record) {
      record = { timestamps: [] };
      this.store.set(key, record);
    }

    // Filter out timestamps outside current window
    record.timestamps = record.timestamps.filter((t) => t > windowStart);

    if (record.timestamps.length >= this.maxRequests) {
      const oldest = record.timestamps[0];
      const resetInSeconds = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      return { allowed: false, remaining: 0, resetInSeconds };
    }

    record.timestamps.push(now);
    const remaining = this.maxRequests - record.timestamps.length;
    const resetInSeconds = Math.ceil(this.windowMs / 1000);
    return { allowed: true, remaining, resetInSeconds };
  }

  public reset(): void {
    this.store.clear();
  }
}

// Pre-configured rate limiters
// 1. Login limiter: 5 attempts per 15 minutes per IP+email
export const loginRateLimiter = new SlidingWindowRateLimiter(15 * 60 * 1000, 5);

// 2. Registration limiter: 5 accounts per 1 hour per IP
export const registerRateLimiter = new SlidingWindowRateLimiter(60 * 60 * 1000, 5);

// 3. Analyze limiter: 30 analysis requests per minute per IP
export const analyzeRateLimiter = new SlidingWindowRateLimiter(60 * 1000, 30);

export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  const realIp = req.headers.get("x-real-ip");
  if (realIp) {
    return realIp.trim();
  }
  return "127.0.0.1";
}

