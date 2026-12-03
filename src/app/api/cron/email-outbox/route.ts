import { NextRequest, NextResponse } from "next/server";
import { drainEmailDeliveryOutbox } from "@/server/email/email-outbox.service";
import { withPublicRoute } from "@/server/http";
import { authorizeCronOrAdmin } from "@/server/security/cron-auth";

export const dynamic = "force-dynamic";

const handleEmailOutboxCron = withPublicRoute(
  async (request: NextRequest) => {
    const auth = await authorizeCronOrAdmin(request);
    if (!auth.authorized) {
      return auth.response;
    }

    const stats = await drainEmailDeliveryOutbox(30);
    return NextResponse.json({
      ok: true,
      stats,
      timestamp: new Date().toISOString(),
    });
  },
  { autoConnectDb: false, defaultErrorMessage: "Email outbox cron failed" }
);

export const GET = handleEmailOutboxCron;
export const POST = handleEmailOutboxCron;
