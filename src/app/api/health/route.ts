import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { sql } from "drizzle-orm";

const startTime = Date.now();

export async function GET() {
  const probeStart = Date.now();
  let dbStatus: "connected" | "disconnected" = "disconnected";
  let latencyMs = 0;
  let dbError: string | undefined;

  try {
    const db = await getDb();
    // Lightweight probe query
    await db.execute(sql`SELECT 1`);
    dbStatus = "connected";
    latencyMs = Date.now() - probeStart;
  } catch (err: any) {
    dbStatus = "disconnected";
    latencyMs = Date.now() - probeStart;
    dbError = process.env.NODE_ENV === "production" ? "Database connectivity check failed." : err.message;
  }

  const isHealthy = dbStatus === "connected";
  const statusCode = isHealthy ? 200 : 503;

  return NextResponse.json(
    {
      status: isHealthy ? "healthy" : "unhealthy",
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor((Date.now() - startTime) / 1000),
      environment: process.env.NODE_ENV || "development",
      database: {
        status: dbStatus,
        latencyMs,
        ...(dbError ? { error: dbError } : {}),
      },
      version: "1.0.0",
    },
    { status: statusCode }
  );
}

