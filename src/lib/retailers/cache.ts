import { ProductExtractionResult, ChartExtractionResult } from "./types";
import { logger } from "../observability/logger";

export interface CachedExtraction {
  product: ProductExtractionResult;
  chart: ChartExtractionResult;
  timestamp: number;
  ttlMs: number;
}

/**
 * Pluggable Storage Provider Interface for Product & Size Chart Caching.
 * Decouples extraction logic from physical cache storage engines (In-Memory, Redis, Memcached, KV).
 */
export interface IExtractionCacheStore {
  get(key: string): CachedExtraction | null | Promise<CachedExtraction | null>;
  set(key: string, data: CachedExtraction): void | Promise<void>;
  delete(key: string): boolean | Promise<boolean>;
  clear(): void | Promise<void>;
  size(): number | Promise<number>;
}

/**
 * In-Memory True LRU Storage Engine with Map-based ordering.
 * Process-local, sub-millisecond retrieval.
 */
export class InMemoryLRUStore implements IExtractionCacheStore {
  private store: Map<string, CachedExtraction> = new Map();
  private maxEntries: number;

  constructor(maxEntries: number = 200) {
    this.maxEntries = maxEntries;
  }

  get(key: string): CachedExtraction | null {
    const entry = this.store.get(key);
    if (!entry) return null;

    const now = Date.now();
    if (now - entry.timestamp > entry.ttlMs) {
      this.store.delete(key);
      return null;
    }

    // Refresh LRU position (delete & re-set moves key to end of Map)
    this.store.delete(key);
    this.store.set(key, entry);

    return entry;
  }

  set(key: string, data: CachedExtraction): void {
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey) this.store.delete(oldestKey);
    }
    this.store.set(key, data);
  }

  delete(key: string): boolean {
    return this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  size(): number {
    return this.store.size;
  }
}

/**
 * Extraction Cache Manager with TTL expiration, in-flight request coalescing,
 * and variant-aware canonical key normalization.
 *
 * PRODUCTION ARCHITECTURE & HORIZONTAL SCALING:
 * - Current Implementation: Uses `InMemoryLRUStore` by default. Runs in the local Node.js process.
 * - Multi-Instance Limitations: In serverless deployments (e.g. Vercel Functions across independent workers),
 *   memory is not shared across isolated containers. Each container maintains an independent LRU cache.
 * - Future Redis Migration: To share cache across all serverless instances, implement `IExtractionCacheStore`
 *   with an external client (e.g., Upstash Redis / Vercel KV) and initialize:
 *   `new ProductExtractionCache(new RedisCacheStore(redisClient))`.
 *   The API routes, adapters, and sizing engine require zero code modifications.
 */
export class ProductExtractionCache {
  private store: IExtractionCacheStore;
  private inFlightRequests: Map<string, Promise<any>> = new Map();
  private defaultTtlMs: number;

  constructor(
    storeOrTtl?: IExtractionCacheStore | number,
    maxEntriesOrDefaultTtl?: number
  ) {
    if (typeof storeOrTtl === "number") {
      this.defaultTtlMs = storeOrTtl;
      this.store = new InMemoryLRUStore(maxEntriesOrDefaultTtl || 200);
    } else {
      this.store = storeOrTtl || new InMemoryLRUStore(200);
      this.defaultTtlMs = maxEntriesOrDefaultTtl || 15 * 60 * 1000;
    }
  }

  /**
   * Generates a normalized canonical cache key from target URL and optional variant.
   * Strips marketing parameters and canonicalizes variant query parameter.
   */
  buildKey(rawUrl: string, variantId?: string): string {
    try {
      const u = new URL(rawUrl.trim());

      const trackingParams = [
        "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
        "fbclid", "gclid", "ref", "aff", "_ga", "mc_cid", "mc_eid",
      ];
      trackingParams.forEach((p) => u.searchParams.delete(p));

      let activeVariantId = variantId;
      if (!activeVariantId && u.searchParams.has("variant")) {
        activeVariantId = u.searchParams.get("variant") || undefined;
      }
      u.searchParams.delete("variant");

      // Sort remaining query parameters for deterministic keys
      u.searchParams.sort();

      const normalizedSearch = u.searchParams.toString();
      const baseKey = `${u.hostname.toLowerCase()}${u.pathname}${normalizedSearch ? `?${normalizedSearch}` : ""}`;

      return activeVariantId ? `${baseKey}#variant=${activeVariantId}` : baseKey;
    } catch {
      return variantId ? `${rawUrl.trim()}#variant=${variantId}` : rawUrl.trim();
    }
  }

  /**
   * Retrieves an item from cache if not expired.
   */
  get(url: string, variantId?: string): CachedExtraction | null {
    const key = this.buildKey(url, variantId);
    const result = this.store.get(key) as CachedExtraction | null;

    if (result) {
      logger.debug("Cache hit", {
        event: "cache_hit",
        cacheKey: key,
        domain: result.product.domain,
        variantId,
      });
    } else {
      logger.debug("Cache miss", {
        event: "cache_miss",
        cacheKey: key,
        variantId,
      });
    }

    return result;
  }

  /**
   * Stores a successful extraction in cache. Never stores failed extractions.
   */
  set(
    url: string,
    data: { product: ProductExtractionResult; chart: ChartExtractionResult },
    variantId?: string,
    ttlMs: number = this.defaultTtlMs
  ): void {
    if (data.product.status !== "success" && data.product.status !== "partial") {
      return;
    }

    const key = this.buildKey(url, variantId);
    this.store.set(key, {
      product: data.product,
      chart: data.chart,
      timestamp: Date.now(),
      ttlMs,
    });
  }

  /**
   * Explicitly invalidates an item in cache.
   */
  invalidate(url: string, variantId?: string): boolean {
    const key = this.buildKey(url, variantId);
    return Boolean(this.store.delete(key));
  }

  /**
   * Deduplicates concurrent in-flight requests for the same key.
   */
  async deduplicate<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
    const existing = this.inFlightRequests.get(key);
    if (existing) {
      logger.debug("Joining in-flight request", { event: "dedup_joined", cacheKey: key });
      return existing as Promise<T>;
    }

    const promise = (async () => {
      try {
        return await fetcher();
      } finally {
        this.inFlightRequests.delete(key);
      }
    })();

    this.inFlightRequests.set(key, promise);
    return promise;
  }

  clear(): void {
    this.store.clear();
    this.inFlightRequests.clear();
  }

  size(): number {
    return Number(this.store.size());
  }
}

export const extractionCache = new ProductExtractionCache();
