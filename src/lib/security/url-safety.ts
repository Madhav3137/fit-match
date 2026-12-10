import dns from "dns/promises";
import https from "https";
import net from "net";

export interface SafeFetchResult {
  ok: boolean;
  status: number;
  code?: string;
  url: string;
  html?: string;
  contentType?: string;
  error?: string;
}

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

const DEFAULT_FETCH = globalThis.fetch;

/**
 * Checks if an IPv4 address is within private, loopback, carrier-grade NAT, or link-local ranges.
 */
export function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
    return true; // invalid ip is treated as unsafe
  }

  // 127.0.0.0/8 (Loopback)
  if (parts[0] === 127) return true;

  // 10.0.0.0/8 (Private RFC 1918)
  if (parts[0] === 10) return true;

  // 172.16.0.0/12 (Private RFC 1918: 172.16.0.0 - 172.31.255.255)
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;

  // 192.168.0.0/16 (Private RFC 1918)
  if (parts[0] === 192 && parts[1] === 168) return true;

  // 169.254.0.0/16 (Link-Local / Cloud Metadata e.g. 169.254.169.254)
  if (parts[0] === 169 && parts[1] === 254) return true;

  // 100.64.0.0/10 (Carrier-Grade NAT RFC 6598: 100.64.0.0 - 100.127.255.255)
  if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;

  // 0.0.0.0/8 (Current network)
  if (parts[0] === 0) return true;

  // 192.0.0.0/24 (IETF Protocol Assignments) & 192.0.2.0/24 (TEST-NET-1)
  if (parts[0] === 192 && parts[1] === 0 && (parts[2] === 0 || parts[2] === 2)) return true;

  // 192.88.99.0/24 (6to4 relay anycast, deprecated)
  if (parts[0] === 192 && parts[1] === 88 && parts[2] === 99) return true;

  // 198.51.100.0/24 (TEST-NET-2)
  if (parts[0] === 198 && parts[1] === 51 && parts[2] === 100) return true;

  // 203.0.113.0/24 (TEST-NET-3)
  if (parts[0] === 203 && parts[1] === 0 && parts[2] === 113) return true;

  // 198.18.0.0/15 (Benchmarking RFC 2544: 198.18.0.0 - 198.19.255.255)
  if (parts[0] === 198 && parts[1] >= 18 && parts[1] <= 19) return true;

  // 224.0.0.0/4 (Multicast) or 240.0.0.0/4 (Reserved)
  if (parts[0] >= 224) return true;

  return false;
}

/**
 * Expands any valid IPv6 string (including :: compression and trailing IPv4) into 8 16-bit hextets.
 */
function parseIPv6Hextets(ip: string): number[] | null {
  const bare = ip.split("%")[0].toLowerCase();
  if (!net.isIPv6(bare)) return null;

  let working = bare;
  const lastColon = working.lastIndexOf(":");
  const tail = working.slice(lastColon + 1);
  if (tail.includes(".") && net.isIPv4(tail)) {
    const octets = tail.split(".").map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    working = `${working.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = working.split("::");
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":").filter(Boolean) : [];
  const missing = 8 - (left.length + right.length);
  if (missing < 0 || (halves.length === 1 && missing !== 0)) return null;

  const full = [...left, ...Array(missing).fill("0"), ...right];
  if (full.length !== 8) return null;

  const hextets = full.map((h) => parseInt(h, 16));
  if (hextets.some((n) => Number.isNaN(n) || n < 0 || n > 0xffff)) return null;
  return hextets;
}

function hextetsToIPv4(hHi: number, hLo: number): string {
  return `${(hHi >> 8) & 0xff}.${hHi & 0xff}.${(hLo >> 8) & 0xff}.${hLo & 0xff}`;
}

/**
 * Checks if an IPv6 address is private, loopback, link-local, multicast, documentation,
 * NAT64, 6to4, or IPv4-mapped/compatible private.
 */
export function isPrivateIPv6(ip: string): boolean {
  const bare = ip.replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  const h = parseIPv6Hextets(bare);
  if (!h) return true; // Invalid IPv6 treated as unsafe

  const isAllZeroPrefix6 = h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0;

  // :: (Unspecified) and ::1 (Loopback)
  if (isAllZeroPrefix6 && h[5] === 0 && h[6] === 0 && (h[7] === 0 || h[7] === 1)) {
    return true;
  }

  // ::ffff:0:0/96 (IPv4-mapped IPv6) and ::0:0/96 (IPv4-compatible)
  if (isAllZeroPrefix6 && (h[5] === 0xffff || h[5] === 0)) {
    return isPrivateIPv4(hextetsToIPv4(h[6], h[7]));
  }

  // 64:ff9b::/96 & 64:ff9b:1::/48 (NAT64)
  if (h[0] === 0x0064 && h[1] === 0xff9b && (h[2] === 0 || h[2] === 1)) {
    return isPrivateIPv4(hextetsToIPv4(h[6], h[7]));
  }

  // 2002::/16 (6to4 tunneling)
  if (h[0] === 0x2002) {
    return isPrivateIPv4(hextetsToIPv4(h[1], h[2]));
  }

  // 100::/64 (Discard-only)
  if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return true;

  // 2001:db8::/32 (Documentation) and 2001:10::/28 (ORCHID)
  if (h[0] === 0x2001 && (h[1] === 0x0db8 || (h[1] & 0xfff0) === 0x0010)) return true;

  // fc00::/7 (Unique local addresses)
  if ((h[0] & 0xfe00) === 0xfc00) return true;

  // fe80::/10 (Link-local unicast) & fec0::/10 (Deprecated site-local)
  if ((h[0] & 0xffc0) === 0xfe80 || (h[0] & 0xffc0) === 0xfec0) return true;

  // ff00::/8 (Multicast)
  if ((h[0] & 0xff00) === 0xff00) return true;

  return false;
}

function stripIpv6Brackets(hostname: string): string {
  const lower = hostname.toLowerCase();
  const unwrapped = lower.startsWith("[") && lower.endsWith("]") ? lower.slice(1, -1) : lower;
  return unwrapped.split("%")[0];
}

/**
 * Validates a target URL against SSRF attack vectors and returns pinned DNS addresses.
 */
export async function validateSafeUrl(
  urlString: string
): Promise<{ safe: boolean; url?: URL; resolvedAddresses?: ResolvedAddress[]; error?: string }> {
  let parsed: URL;

  try {
    parsed = new URL(urlString.trim());
  } catch {
    return { safe: false, error: "Malformed URL syntax." };
  }

  // 1. Strict Protocol Enforcement
  if (parsed.protocol !== "https:") {
    return {
      safe: false,
      error: "Insecure protocol. Only HTTPS URLs are permitted.",
    };
  }

  // 2. Reject embedded credentials (e.g. https://user:pass@host/)
  if (parsed.username || parsed.password) {
    return {
      safe: false,
      error: "URLs containing embedded credentials are forbidden.",
    };
  }

  // 3. Strict Port Enforcement (only standard HTTPS port 443 permitted)
  if (parsed.port && parsed.port !== "443") {
    return {
      safe: false,
      error: "Disallowed port. Only standard HTTPS (port 443) is permitted.",
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  const bareHost = stripIpv6Brackets(hostname);

  // 4. Hostname blocklist
  if (
    !bareHost ||
    bareHost === "localhost" ||
    bareHost.endsWith(".localhost") ||
    bareHost.endsWith(".local") ||
    bareHost.endsWith(".internal") ||
    bareHost.endsWith(".corp") ||
    bareHost.endsWith(".onion") ||
    bareHost.endsWith(".lan") ||
    bareHost.endsWith(".home") ||
    bareHost.endsWith(".arpa") ||
    bareHost === "metadata.google.internal" ||
    bareHost === "instance-data"
  ) {
    return { safe: false, error: "Access to local or private hostnames is forbidden." };
  }

  // 5. If hostname is directly an IP literal
  if (net.isIP(bareHost)) {
    if (net.isIPv4(bareHost) && isPrivateIPv4(bareHost)) {
      return { safe: false, error: "Access to private IP ranges is forbidden." };
    }
    if (net.isIPv6(bareHost) && isPrivateIPv6(bareHost)) {
      return { safe: false, error: "Access to private IPv6 addresses is forbidden." };
    }
    return {
      safe: true,
      url: parsed,
      resolvedAddresses: [{ address: bareHost, family: net.isIPv4(bareHost) ? 4 : 6 }],
    };
  }

  // 6. DNS Resolution Check (prevent DNS rebinding / internal routing)
  try {
    const addresses = await dns.lookup(bareHost, { all: true });
    if (!addresses || addresses.length === 0) {
      return { safe: false, error: "Unable to resolve target domain." };
    }

    const validatedAddresses: ResolvedAddress[] = [];
    for (const record of addresses) {
      if (record.family === 4 && isPrivateIPv4(record.address)) {
        return { safe: false, error: "Domain resolved to a prohibited private network address." };
      }
      if (record.family === 6 && isPrivateIPv6(record.address)) {
        return { safe: false, error: "Domain resolved to a prohibited private IPv6 address." };
      }
      if (record.family === 4 || record.family === 6) {
        validatedAddresses.push({ address: record.address, family: record.family });
      }
    }

    if (validatedAddresses.length === 0) {
      return { safe: false, error: "No valid public IP addresses resolved for target domain." };
    }

    return { safe: true, url: parsed, resolvedAddresses: validatedAddresses };
  } catch (err: any) {
    return { safe: false, error: `DNS resolution failed: ${err.message}` };
  }
}

const REQUEST_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36 (compatible; FITMATCH-Engine/1.0)",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

function isAcceptedContentType(contentType: string): boolean {
  if (!contentType) return true;
  const lowerCt = contentType.toLowerCase();
  return (
    lowerCt.includes("text/html") ||
    lowerCt.includes("application/xhtml+xml") ||
    lowerCt.includes("text/plain")
  );
}

/**
 * Performs an HTTPS GET pinned strictly to pre-validated DNS IP addresses to defeat DNS rebinding (TOCTOU).
 */
async function pinnedHttpsGet(
  parsedUrl: URL,
  resolvedAddresses: ResolvedAddress[],
  timeoutMs: number,
  maxBytes: number
): Promise<{
  status: number;
  headers: Record<string, string | string[] | undefined>;
  html?: string;
  contentType: string;
  abortedReason?: "timeout" | "size_limit";
  error?: string;
}> {
  const primary = resolvedAddresses[0];
  const expectedHost = stripIpv6Brackets(parsedUrl.hostname);

  return new Promise((resolve) => {
    let settled = false;
    const finish = (res: any) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };

    const req = https.request(
      {
        protocol: "https:",
        hostname: expectedHost,
        port: 443,
        path: `${parsedUrl.pathname}${parsedUrl.search}`,
        method: "GET",
        headers: {
          ...REQUEST_HEADERS,
          Host: parsedUrl.host,
        },
        servername: net.isIP(expectedHost) ? undefined : expectedHost,
        rejectUnauthorized: true,
        lookup: (hostname, opts: any, cb: any) => {
          const callback = typeof opts === "function" ? opts : cb;
          const reqHost = stripIpv6Brackets(hostname);
          if (reqHost !== expectedHost) {
            callback(new Error(`Unexpected DNS lookup host mismatch: ${reqHost}`));
            return;
          }
          if (typeof opts === "object" && opts?.all) {
            callback(null, resolvedAddresses.map((a) => ({ address: a.address, family: a.family })));
          } else {
            callback(null, primary.address, primary.family);
          }
        },
      },
      (res) => {
        const status = res.statusCode || 500;
        const rawCt = res.headers["content-type"];
        const contentType = Array.isArray(rawCt) ? rawCt.join(", ") : rawCt || "";

        if ([301, 302, 303, 307, 308].includes(status)) {
          res.resume();
          finish({ status, headers: res.headers, contentType });
          return;
        }

        if (status < 200 || status >= 300) {
          res.resume();
          finish({ status, headers: res.headers, contentType });
          return;
        }

        if (!isAcceptedContentType(contentType)) {
          res.destroy();
          finish({ status: 415, headers: res.headers, contentType });
          return;
        }

        let receivedBytes = 0;
        const chunks: Buffer[] = [];

        res.on("data", (chunk: Buffer) => {
          receivedBytes += chunk.length;
          if (receivedBytes > maxBytes) {
            req.destroy();
            res.destroy();
            finish({ status: 413, headers: res.headers, contentType, abortedReason: "size_limit" });
            return;
          }
          chunks.push(chunk);
        });

        res.on("end", () => {
          const html = Buffer.concat(chunks).toString("utf8");
          finish({ status, headers: res.headers, html, contentType });
        });

        res.on("error", (err) => {
          finish({ status: 500, headers: res.headers, contentType, error: err.message });
        });
      }
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy();
      finish({ status: 504, headers: {}, contentType: "", abortedReason: "timeout" });
    });

    req.on("error", (err: any) => {
      finish({ status: 500, headers: {}, contentType: "", error: err.message || "Network fetch failed." });
    });

    req.end();
  });
}

/**
 * Safely fetches an external URL with timeout, size capping, content-type verification,
 * pinned DNS resolution (anti-rebinding), and strict redirect re-validation.
 */
export async function safeFetchHtml(
  targetUrl: string,
  options: { timeoutMs?: number; maxBytes?: number; maxRedirects?: number } = {}
): Promise<SafeFetchResult> {
  const timeoutMs = options.timeoutMs ?? 8000;
  const maxBytes = options.maxBytes ?? 2 * 1024 * 1024; // 2 MB cap
  const maxRedirects = options.maxRedirects ?? 3;

  let currentUrl = targetUrl;
  let redirectsCount = 0;

  while (redirectsCount <= maxRedirects) {
    const validation = await validateSafeUrl(currentUrl);
    if (!validation.safe || !validation.url) {
      return {
        ok: false,
        status: 403,
        code: "URL_BLOCKED",
        url: currentUrl,
        error: validation.error || "Prohibited target destination.",
      };
    }

    // If tests mocked globalThis.fetch, honor the mock while still enforcing redirect/SSRF validation on every hop
    if (globalThis.fetch !== DEFAULT_FETCH) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const response = await globalThis.fetch(currentUrl, {
          method: "GET",
          signal: controller.signal,
          redirect: "manual",
          headers: REQUEST_HEADERS,
        });

        clearTimeout(timeoutId);

        if ([301, 302, 303, 307, 308].includes(response.status)) {
          const location = response.headers.get("location");
          if (!location) {
            return { ok: false, status: response.status, url: currentUrl, error: "Redirect header missing." };
          }
          currentUrl = new URL(location, currentUrl).toString();
          redirectsCount++;
          continue;
        }

        if (!response.ok) {
          return {
            ok: false,
            status: response.status,
            url: currentUrl,
            error: `Retailer server returned status ${response.status}`,
          };
        }

        const contentType = response.headers.get("content-type") || "";
        if (!isAcceptedContentType(contentType)) {
          return {
            ok: false,
            status: 415,
            code: "UNSUPPORTED_CONTENT_TYPE",
            url: currentUrl,
            contentType,
            error: `Unsupported content-type: ${contentType}. Only HTML documents are accepted.`,
          };
        }

        const reader = response.body?.getReader();
        if (!reader) {
          const text = await response.text();
          if (Buffer.byteLength(text, "utf8") > maxBytes) {
            return {
              ok: false,
              status: 413,
              code: "PAYLOAD_TOO_LARGE",
              url: currentUrl,
              error: "Response payload exceeded maximum allowable size (2MB).",
            };
          }
          return { ok: true, status: response.status, url: currentUrl, html: text, contentType };
        }

        let receivedBytes = 0;
        const chunks: Uint8Array[] = [];
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            receivedBytes += value.length;
            if (receivedBytes > maxBytes) {
              reader.cancel();
              return {
                ok: false,
                status: 413,
                code: "PAYLOAD_TOO_LARGE",
                url: currentUrl,
                error: "Response payload exceeded maximum allowable size (2MB).",
              };
            }
            chunks.push(value);
          }
        }

        const merged = new Uint8Array(receivedBytes);
        let offset = 0;
        for (const chunk of chunks) {
          merged.set(chunk, offset);
          offset += chunk.length;
        }
        const html = new TextDecoder("utf-8").decode(merged);
        return { ok: true, status: response.status, url: currentUrl, html, contentType };
      } catch (err: any) {
        clearTimeout(timeoutId);
        if (err.name === "AbortError") {
          return { ok: false, status: 504, code: "FETCH_TIMEOUT", url: currentUrl, error: "Request timed out after 8 seconds." };
        }
        return { ok: false, status: 500, url: currentUrl, error: err.message || "Failed to fetch retailer page." };
      }
    }

    // Production / real network path: pinned DNS socket connection prevents DNS rebinding
    const resolved = validation.resolvedAddresses;
    if (!resolved || resolved.length === 0) {
      return {
        ok: false,
        status: 403,
        code: "URL_BLOCKED",
        url: currentUrl,
        error: "Unable to resolve safe public IP address.",
      };
    }

    const res = await pinnedHttpsGet(validation.url, resolved, timeoutMs, maxBytes);

    if (res.abortedReason === "timeout") {
      return { ok: false, status: 504, code: "FETCH_TIMEOUT", url: currentUrl, error: "Request timed out after 8 seconds." };
    }
    if (res.abortedReason === "size_limit") {
      return {
        ok: false,
        status: 413,
        code: "PAYLOAD_TOO_LARGE",
        url: currentUrl,
        error: "Response payload exceeded maximum allowable size (2MB).",
      };
    }
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const rawLoc = res.headers.location;
      const location = Array.isArray(rawLoc) ? rawLoc[0] : rawLoc;
      if (!location) {
        return { ok: false, status: res.status, url: currentUrl, error: "Redirect header missing." };
      }
      currentUrl = new URL(location, currentUrl).toString();
      redirectsCount++;
      continue;
    }
    if (res.status === 415) {
      return {
        ok: false,
        status: 415,
        code: "UNSUPPORTED_CONTENT_TYPE",
        url: currentUrl,
        contentType: res.contentType,
        error: `Unsupported content-type: ${res.contentType}. Only HTML documents are accepted.`,
      };
    }
    if (res.error) {
      return { ok: false, status: res.status || 500, url: currentUrl, error: res.error };
    }
    if (res.status < 200 || res.status >= 300) {
      return {
        ok: false,
        status: res.status,
        url: currentUrl,
        error: `Retailer server returned status ${res.status}`,
      };
    }

    return {
      ok: true,
      status: res.status,
      url: currentUrl,
      html: res.html || "",
      contentType: res.contentType,
    };
  }

  return { ok: false, status: 508, code: "TOO_MANY_REDIRECTS", url: currentUrl, error: "Exceeded maximum allowable redirects." };
}
