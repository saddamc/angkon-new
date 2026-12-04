import { NextResponse } from "next/server";
import { getServerConfig } from "@/server/env/config";

/**
 * Liveness endpoint for the container orchestrator.
 *
 * `GET /api/health` stays independent from MongoDB and external services: a
 * deployment platform needs to know that the HTTP server is accepting traffic
 * before it can safely route requests to the instance (a database outage must
 * never block a rolling deploy).
 *
 * `GET /api/health?db=1` additionally checks the database and answers 503 when
 * it is unreachable, so you can see from a browser why the storefront fell back
 * to the static catalog. The response never contains credentials, connection
 * strings or host names — only a reason code and the driver's error class.
 *
 * `deployment` says which build is answering: the Coolify app ID, the git commit
 * and when this process started. After a deploy, `startedAt` must be recent and
 * `commit` must match the pushed commit; if not, traffic still reaches an older
 * container (for example a second app that claims the same domain).
 */
export const dynamic = "force-dynamic";

const DB_CHECK_TIMEOUT_MS = 8000;

type DbReason =
  | "auth_failed"
  | "dns_resolution_failed"
  | "timeout"
  | "network_error"
  | "missing_or_invalid_config"
  | "cooldown_after_failure"
  | "unknown";

function classifyDbError(error: unknown): DbReason {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  if (/auth|authentication|bad auth|unauthorized|SCRAM/i.test(text)) return "auth_failed";
  if (/querySrv|queryTxt|ENOTFOUND|EAI_AGAIN|ESERVFAIL|EREFUSED/i.test(text)) return "dns_resolution_failed";
  if (/MONGODB_CONNECTION_COOLDOWN/.test(text)) return "cooldown_after_failure";
  if (/timed out|timeout|ETIMEDOUT|ServerSelection/i.test(text)) return "timeout";
  if (/ECONNREFUSED|ECONNRESET|MongoNetwork|socket|TLS|SSL/i.test(text)) return "network_error";
  if (/Missing database configuration|Conflicting database|Invalid .*URI|parse/i.test(text)) {
    return "missing_or_invalid_config";
  }
  return "unknown";
}

async function checkDatabase() {
  const started = Date.now();
  try {
    const { connectToDatabase } = await import("@/server/db/mongodb");
    const ping = (async () => {
      const m = await connectToDatabase();
      await m.connection.db!.admin().ping();
      return m.connection.db!.databaseName;
    })();
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("health db check timed out")), DB_CHECK_TIMEOUT_MS)
    );
    const database = await Promise.race([ping, timeout]);
    return { ok: true as const, database, latencyMs: Date.now() - started };
  } catch (error) {
    const reason = classifyDbError(error);
    // Full detail goes to the server log only (Coolify → Logs), never to the public response.
    console.error(`[health] database check failed (${reason}):`, error);
    return {
      ok: false as const,
      reason,
      errorName: error instanceof Error ? error.name : "Error",
      latencyMs: Date.now() - started,
    };
  }
}

export async function GET(request: Request) {
  // Report the port that actually handled this request. Production contract:
  // port: 3000. This keeps local development on :3001 honest as well.
  const requestUrl = new URL(request.url);
  const port = Number(requestUrl.port) || getServerConfig().env.port;
  const wantDb = requestUrl.searchParams.get("db") === "1";

  const db = wantDb ? await checkDatabase() : undefined;
  const uptime = process.uptime();
  const { appId, commit } = getServerConfig().deployment;

  return NextResponse.json(
    {
      status: db && !db.ok ? "degraded" : "ok",
      uptime,
      timestamp: new Date().toISOString(),
      port,
      deployment: {
        appId,
        commit,
        startedAt: new Date(Date.now() - uptime * 1000).toISOString(),
      },
      ...(db ? { db } : {}),
    },
    {
      status: db && !db.ok ? 503 : 200,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}

export function HEAD() {
  return new NextResponse(null, {
    status: 200,
    headers: {
      "Cache-Control": "no-store, max-age=0",
    },
  });
}
