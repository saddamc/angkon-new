import { NextRequest, NextResponse } from "next/server";
import { runMetaQueueDrainPass } from "@/server/jobs/meta-queue-worker";
import { withPublicRoute } from "@/server/http";
import { authorizeCronOrAdmin } from "@/server/security/cron-auth";

export const dynamic = "force-dynamic";

/**
 * GET/POST /api/cron/meta-queue
 *
 * Dedicated cron trigger for draining the Meta Conversions API queue.
 * Allows multi-replica deployments (Coolify, Kubernetes, ECS) to disable
 * in-process timers via DISABLE_IN_PROCESS_WORKERS=true and run the worker
 * through a single centralized cron job.
 */
const handleQueueDrainCron = withPublicRoute(
  async (request: NextRequest) => {
    const auth = await authorizeCronOrAdmin(request);
    if (!auth.authorized) {
      return auth.response;
    }

    await runMetaQueueDrainPass(auth.tenantId);
    return NextResponse.json({
      ok: true,
      message: "Meta CAPI queue drain pass executed successfully.",
      timestamp: new Date().toISOString(),
    });
  },
  { autoConnectDb: false, defaultErrorMessage: "Queue drain failed" }
);

export const GET = handleQueueDrainCron;
export const POST = handleQueueDrainCron;
