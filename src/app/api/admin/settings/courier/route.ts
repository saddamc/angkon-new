import { NextResponse } from "next/server";
import { z } from "zod";
import { Settings } from "@/models/Settings";
import { AdminAuditLog } from "@/models/AdminAuditLog";
import { courierService } from "@/server/courier";
import {
  COURIER_SETTINGS_KEY,
  getCourierSettings,
  invalidateCourierSettingsCache,
  normalizeCourierSettings,
} from "@/server/courier/settings";
import { getServerConfig } from "@/server/env/config";
import { withAdminRoute, parseJsonBody } from "@/server/http";
import { clientIp } from "@/server/security/rate-limit";

export const dynamic = "force-dynamic";

const courierSettingsSchema = z.record(z.string(), z.unknown());

export const GET = withAdminRoute(
  async () => {
    const [settings, diagnostics] = await Promise.all([
      getCourierSettings(),
      courierService.getDiagnostics(),
    ]);

    return NextResponse.json(
      {
        settings,
        providers: courierService.getProviderStatuses(settings),
        webhooks: {
          // The webhook route accepts STEADFAST_WEBHOOK_TOKEN or
          // STEADFAST_WEBHOOK_SECRET — the indicator must match both.
          steadfast: Boolean(getServerConfig().courier.steadfastWebhookToken),
          pathao: false,
          redx: false,
        },
        diagnostics,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  },
  { superAdminOnly: true }
);

export const PUT = withAdminRoute(
  async (request, auth) => {
    const body = await parseJsonBody(request, courierSettingsSchema);
    const normalized = normalizeCourierSettings(body);

    const existing = await Settings.findOne({ key: COURIER_SETTINGS_KEY }).lean();

    await Settings.findOneAndUpdate(
      { tenantId: auth.tenantId, key: COURIER_SETTINGS_KEY },
      {
        $set: {
          tenantId: auth.tenantId,
          key: COURIER_SETTINGS_KEY,
          value: normalized,
        },
      },
      { upsert: true, new: true }
    );

    invalidateCourierSettingsCache();

    await AdminAuditLog.create({
      tenantId: auth.tenantId,
      actor: auth.user,
      action: "settings.courier.update",
      targetType: "settings",
      targetId: COURIER_SETTINGS_KEY,
      before: (existing?.value as Record<string, unknown>) || null,
      after: normalized as unknown as Record<string, unknown>,
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent") || "",
    }).catch((auditErr) => console.warn("Admin audit log write failed:", auditErr));

    return NextResponse.json({ ok: true, settings: normalized });
  },
  { superAdminOnly: true }
);
