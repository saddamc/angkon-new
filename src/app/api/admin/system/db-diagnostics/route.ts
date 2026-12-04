import os from "node:os";
import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { getDatabaseDiagnostics } from "@/server/db/mongodb";
import { validateServerEnv } from "@/server/env/env-schema";
import { withAdminRoute } from "@/server/http";
import { countErrorsSince } from "@/server/observability/error-buffer";

export const dynamic = "force-dynamic";

function toMb(bytes: number): number {
  return Math.round(bytes / 1024 / 1024);
}

function collectSystemSnapshot(dbPingMs: number | null) {
  const mem = process.memoryUsage();
  const [loadAvg1m, loadAvg5m, loadAvg15m] = os.loadavg();
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

  return {
    memory: {
      rssMb: toMb(mem.rss),
      heapUsedMb: toMb(mem.heapUsed),
      heapTotalMb: toMb(mem.heapTotal),
    },
    cpu: {
      loadAvg1m,
      loadAvg5m,
      loadAvg15m,
    },
    dbPingMs,
    envValidation: validateServerEnv(process.env).summary,
    recentErrors: {
      warningAndAbove24h: countErrorsSince(since24h, "WARNING"),
      serious24h: countErrorsSince(since24h, "ERROR"),
      critical24h: countErrorsSince(since24h, "CRITICAL"),
    },
  };
}

export const GET = withAdminRoute(async () => {
  const start = performance.now();
  if (mongoose.connection.db) {
    await mongoose.connection.db.admin().ping();
  }
  const dbPingMs = Math.round((performance.now() - start) * 100) / 100;
  const diagnostics = getDatabaseDiagnostics();

  return NextResponse.json(
    {
      success: true,
      data: diagnostics,
      system: collectSystemSnapshot(dbPingMs),
      timestamp: new Date().toISOString(),
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    }
  );
});
