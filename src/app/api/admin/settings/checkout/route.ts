import { NextResponse } from "next/server";
import { z } from "zod";
import { Settings } from "@/models/Settings";
import { AdminAuditLog } from "@/models/AdminAuditLog";
import {
  CHECKOUT_SETTINGS_KEY,
  getCheckoutSettings,
  normalizeCheckoutSettings,
  invalidateCheckoutSettingsCache,
} from "@/server/settings/checkout-settings";
import { withAdminRoute, parseJsonBody } from "@/server/http";
import { clientIp } from "@/server/security/rate-limit";

export const dynamic = "force-dynamic";

const checkoutUpdateSchema = z.record(z.string(), z.unknown());

// Checkout settings include online payment (SSLCOMMERZ) controls, so they are
// restricted to super administrators — both reads and writes.
export const GET = withAdminRoute(
  async () => {
    const settings = await getCheckoutSettings();
    return NextResponse.json(settings, { headers: { "Cache-Control": "no-store" } });
  },
  { superAdminOnly: true, autoConnectDb: false }
);

export const POST = withAdminRoute(
  async (request, auth) => {
    const body = await parseJsonBody(request, checkoutUpdateSchema);
    const current = await getCheckoutSettings();
    const normalized = normalizeCheckoutSettings({ ...current, ...body });

    await Settings.findOneAndUpdate(
      { key: CHECKOUT_SETTINGS_KEY },
      { $set: { value: normalized } },
      { upsert: true, returnDocument: "after" }
    );
    invalidateCheckoutSettingsCache();

    await AdminAuditLog.create({
      tenantId: auth.tenantId,
      actor: auth.user,
      action: "settings.checkout.update",
      targetType: "settings",
      targetId: "checkout",
      before: current as unknown as Record<string, unknown>,
      after: normalized as unknown as Record<string, unknown>,
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent") || "",
    }).catch((auditErr) => console.warn("Admin audit log write failed:", auditErr));

    return NextResponse.json({ success: true, settings: normalized });
  },
  { superAdminOnly: true }
);
