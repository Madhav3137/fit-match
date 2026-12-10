import { describe, it, expect, vi } from "vitest";
import { isPrivateIPv4, isPrivateIPv6, validateSafeUrl, safeFetchHtml } from "./url-safety";

describe("URL Safety & SSRF Guard", () => {
  it("correctly identifies private, carrier-grade NAT, and loopback IPv4 addresses", () => {
    expect(isPrivateIPv4("127.0.0.1")).toBe(true);
    expect(isPrivateIPv4("127.255.255.255")).toBe(true);
    expect(isPrivateIPv4("10.0.0.5")).toBe(true);
    expect(isPrivateIPv4("172.16.0.1")).toBe(true);
    expect(isPrivateIPv4("172.31.255.254")).toBe(true);
    expect(isPrivateIPv4("192.168.1.100")).toBe(true);
    expect(isPrivateIPv4("169.254.169.254")).toBe(true); // AWS/cloud metadata IP
    expect(isPrivateIPv4("100.64.0.1")).toBe(true); // Carrier-grade NAT
    expect(isPrivateIPv4("100.127.255.254")).toBe(true);
    expect(isPrivateIPv4("192.0.2.1")).toBe(true); // TEST-NET-1
    expect(isPrivateIPv4("198.51.100.1")).toBe(true); // TEST-NET-2
    expect(isPrivateIPv4("203.0.113.1")).toBe(true); // TEST-NET-3
    expect(isPrivateIPv4("0.0.0.0")).toBe(true);
  });

  it("permits public routable IPv4 addresses", () => {
    expect(isPrivateIPv4("8.8.8.8")).toBe(false);
    expect(isPrivateIPv4("1.1.1.1")).toBe(false);
    expect(isPrivateIPv4("104.16.132.229")).toBe(false);
  });

  it("correctly identifies loopback, private, and IPv4-mapped IPv6 addresses", () => {
    expect(isPrivateIPv6("::1")).toBe(true);
    expect(isPrivateIPv6("0:0:0:0:0:0:0:1")).toBe(true);
    expect(isPrivateIPv6("fc00::1")).toBe(true);
    expect(isPrivateIPv6("fe80::1")).toBe(true);
    expect(isPrivateIPv6("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateIPv6("::ffff:10.0.0.1")).toBe(true);
    expect(isPrivateIPv6("::ffff:169.254.169.254")).toBe(true);
  });

  it("rejects non-HTTPS URLs", async () => {
    const res = await validateSafeUrl("http://example.com/product");
    expect(res.safe).toBe(false);
    expect(res.error).toContain("Only HTTPS URLs are permitted");
  });

  it("rejects non-standard ports (e.g. 8080, 6379, 22) for SSRF defense", async () => {
    const res8080 = await validateSafeUrl("https://example.com:8080/product");
    expect(res8080.safe).toBe(false);
    expect(res8080.error).toContain("Only standard HTTPS (port 443) is permitted");

    const res6379 = await validateSafeUrl("https://example.com:6379/keys");
    expect(res6379.safe).toBe(false);

    const res22 = await validateSafeUrl("https://example.com:22/ssh");
    expect(res22.safe).toBe(false);
  });

  it("rejects localhost, private hostnames, and cloud metadata endpoints", async () => {
    const resLocal = await validateSafeUrl("https://localhost/item");
    expect(resLocal.safe).toBe(false);

    const resInternal = await validateSafeUrl("https://api.internal/item");
    expect(resInternal.safe).toBe(false);

    const resMetadata = await validateSafeUrl("https://metadata.google.internal/computeMetadata/v1/");
    expect(resMetadata.safe).toBe(false);

    const resLan = await validateSafeUrl("https://router.lan/admin");
    expect(resLan.safe).toBe(false);
  });

  it("rejects non-HTML content types in safeFetchHtml", async () => {
    // Mock global fetch to return a binary/octet-stream response
    const originalFetch = global.fetch;
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "application/octet-stream" }),
      text: async () => "binary payload",
    });

    const result = await safeFetchHtml("https://example.com/binary.zip");
    expect(result.ok).toBe(false);
    expect(result.status).toBe(415);
    expect(result.error).toContain("Unsupported content-type");

    global.fetch = originalFetch;
  });
});
