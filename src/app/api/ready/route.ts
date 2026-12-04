import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { connectToDatabase } from "@/server/db/mongodb";
import { validateServerEnv } from "@/server/env/env-schema";

/**
 * Readiness endpoint modeled on ShaplaTrade's `/ready`.
 *
 * Unlike `/api/health` (pure liveness — always 200 if the HTTP server is up),
 * `/api/ready` verifies database connectivity and environment config health,
 * returning HTTP 503 if the app cannot currently serve DB-backed traffic.
 */
export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "no-store, max-age=0",
};

export async function GET() {
  const envResult = validateServerEnv(process.env);
  const dbStart = performance.now();
  let dbReady = false;
  let dbLatencyMs: number | null = null;

  try {
    await connectToDatabase();
    if (mongoose.connection.db) {
      await mongoose.connection.db.admin().ping();
    }
    dbLatencyMs = Math.round((performance.now() - dbStart) * 100) / 100;
    dbReady = mongoose.connection.readyState === 1;
  } catch (error) {
    console.error("[Readiness] Database readiness check failed:", error);
  }

  const checks = {
    server: "ok" as const,
    database: dbReady ? ("ok" as const) : ("error" as const),
    dbLatencyMs,
    env: envResult.valid ? ("ok" as const) : ("error" as const),
  };

  if (!dbReady) {
    return NextResponse.json(
      {
        ok: false,
        status: "error",
        message: "Server is not ready.",
        timestamp: new Date().toISOString(),
        checks,
      },
      { status: 503, headers: NO_STORE }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      status: "ok",
      message: "Server is ready.",
      timestamp: new Date().toISOString(),
      checks,
    },
    { status: 200, headers: NO_STORE }
  );
}
