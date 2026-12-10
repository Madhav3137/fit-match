import { describe, it, expect, beforeEach, vi } from "vitest";
import { ProductExtractionCache } from "./cache";
import { ProductExtractionResult, ChartExtractionResult } from "./types";

describe("ProductExtractionCache", () => {
  let cache: ProductExtractionCache;

  beforeEach(() => {
    cache = new ProductExtractionCache(1000, 3); // 1s TTL, max 3 entries
  });

  const mockProduct: ProductExtractionResult = {
    status: "success",
    retailer: "TEST",
    domain: "example.com",
    title: "Test Shirt",
    evidence: [],
    warnings: [],
  };

  const mockChart: ChartExtractionResult = {
    status: "manual_required",
    sourceType: "manual",
    warnings: [],
  };

  it("stores and retrieves cached extraction", () => {
    const url = "https://example.com/product/123";
    cache.set(url, { product: mockProduct, chart: mockChart });

    const cached = cache.get(url);
    expect(cached).not.toBeNull();
    expect(cached?.product.title).toBe("Test Shirt");
  });

  it("normalizes tracking parameters in keys", () => {
    const url1 = "https://example.com/product/123?utm_source=google&utm_medium=cpc";
    const url2 = "https://example.com/product/123";

    cache.set(url1, { product: mockProduct, chart: mockChart });
    const cached = cache.get(url2);
    expect(cached).not.toBeNull();
  });

  it("canonicalizes variant query param to match variantId", () => {
    const urlWithQuery = "https://example.com/product/123?variant=var_abc";
    cache.set(urlWithQuery, { product: mockProduct, chart: mockChart });

    // Should be retrievable either with the URL or by passing variantId directly
    const cached = cache.get("https://example.com/product/123", "var_abc");
    expect(cached).not.toBeNull();
    expect(cached?.product.title).toBe("Test Shirt");
  });

  it("implements true LRU eviction (accessing an item prevents its eviction)", () => {
    // Capacity is 3
    cache.set("https://example.com/p1", { product: { ...mockProduct, title: "P1" }, chart: mockChart });
    cache.set("https://example.com/p2", { product: { ...mockProduct, title: "P2" }, chart: mockChart });
    cache.set("https://example.com/p3", { product: { ...mockProduct, title: "P3" }, chart: mockChart });

    // Access P1 so it becomes the Most Recently Used
    expect(cache.get("https://example.com/p1")?.product.title).toBe("P1");

    // Adding P4 should evict the Least Recently Used (which is now P2, NOT P1!)
    cache.set("https://example.com/p4", { product: { ...mockProduct, title: "P4" }, chart: mockChart });

    expect(cache.get("https://example.com/p1")).not.toBeNull();
    expect(cache.get("https://example.com/p2")).toBeNull(); // P2 evicted!
    expect(cache.get("https://example.com/p3")).not.toBeNull();
    expect(cache.get("https://example.com/p4")).not.toBeNull();
  });

  it("invalidates cached items accurately", () => {
    const url = "https://example.com/product/123";
    cache.set(url, { product: mockProduct, chart: mockChart });
    expect(cache.get(url)).not.toBeNull();

    const removed = cache.invalidate(url);
    expect(removed).toBe(true);
    expect(cache.get(url)).toBeNull();
  });

  it("expires items after TTL", () => {
    const url = "https://example.com/product/123";
    cache.set(url, { product: mockProduct, chart: mockChart }, undefined, 10); // 10ms TTL

    // Fake time advance
    vi.useFakeTimers();
    vi.advanceTimersByTime(20);

    const cached = cache.get(url);
    expect(cached).toBeNull();
    vi.useRealTimers();
  });

  it("deduplicates concurrent in-flight fetches", async () => {
    let callCount = 0;
    const slowFetcher = async () => {
      callCount++;
      await new Promise((res) => setTimeout(res, 50));
      return { product: mockProduct, chart: mockChart };
    };

    const key = "https://example.com/product/abc";
    const [res1, res2] = await Promise.all([
      cache.deduplicate(key, slowFetcher),
      cache.deduplicate(key, slowFetcher),
    ]);

    expect(callCount).toBe(1);
    expect(res1.product.title).toBe("Test Shirt");
    expect(res2.product.title).toBe("Test Shirt");
  });

  it("does not cache failed extractions", () => {
    const failedProduct: ProductExtractionResult = {
      status: "not_found",
      retailer: "UNKNOWN",
      domain: "example.com",
      evidence: [],
      warnings: ["Product not found"],
    };

    const url = "https://example.com/product/fail";
    cache.set(url, { product: failedProduct, chart: mockChart });

    expect(cache.get(url)).toBeNull();
  });
});
