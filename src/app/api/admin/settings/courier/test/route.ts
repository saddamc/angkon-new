import { NextResponse } from "next/server";
import { z } from "zod";
import { AdminAuditLog } from "@/models/AdminAuditLog";
import { courierService } from "@/server/courier";
import { withAdminRoute, parseJsonBody } from "@/server/http";
import { clientIp } from "@/server/security/rate-limit";

export const dynamic = "force-dynamic";

const testConnectionSchema = z.object({
  provider: z.string().trim().min(1).default("steadfast"),
  forceLive: z.boolean().optional().default(false),
});

export const POST = withAdminRoute(
  async (request, auth) => {
    const body = await parseJsonBody(request, testConnectionSchema);
    const result = await courierService.testConnection({
      provider: body.provider,
      actor: auth.user,
      forceLive: body.forceLive,
    });

    await AdminAuditLog.create({
      tenantId: auth.tenantId,
      actor: auth.user,
      action: "settings.courier.connection_test",
      targetType: "settings",
      targetId: body.provider,
      before: null,
      after: {
        ok: result.ok,
        latencyMs: result.latencyMs,
        balance: result.balance ?? null,
      },
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent") || "",
    }).catch((auditErr) => console.warn("Admin audit log write failed:", auditErr));

    return NextResponse.json(result, {
      status: result.ok ? 200 : result.configured ? 502 : 503,
    });
  },
  { superAdminOnly: true }
);
