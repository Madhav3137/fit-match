import { describe, it, expect } from "vitest";
import { GET as healthGET } from "./route";

describe("Infrastructure Health & Readiness Probe (Phase 7)", () => {
  it("returns 200 OK with healthy status and database latency probe", async () => {
    const res = await healthGET();
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.status).toBe("healthy");
    expect(body.database.status).toBe("connected");
    expect(typeof body.database.latencyMs).toBe("number");
    expect(typeof body.uptimeSeconds).toBe("number");
    expect(body.timestamp).toBeDefined();
    expect(body.version).toBe("1.0.0");
  });
});

