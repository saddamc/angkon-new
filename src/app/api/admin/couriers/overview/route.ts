import { NextResponse } from "next/server";
import { courierService, getCourierModeConfig } from "@/server/courier";
import { getCourierSettings } from "@/server/courier/settings";
import { getServerConfig } from "@/server/env/config";
import { withAdminRoute } from "@/server/http";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/couriers/overview
 * Returns live configuration status for supported couriers (Steadfast active, Pathao disabled),
 * Steadfast merchant balance, diagnostics summary, and non-secret preferences.
 */
export const GET = withAdminRoute(async () => {
  const settings = await getCourierSettings();
  const modeConfig = getCourierModeConfig();
  const providerList = courierService.getProviderStatuses(settings);
    const steadfastAdapter = courierService.getAdapter("steadfast", {
      mode: modeConfig.isLive && modeConfig.hasCredentials ? "live" : "mock",
    });

    const isConfigured = steadfastAdapter.isConfigured();
    const [steadfastBalance, diagnostics] = await Promise.all([
      isConfigured && !modeConfig.isMock
        ? steadfastAdapter.getBalance().catch((err: unknown) => ({
            ok: false as const,
            error: {
              code: "upstream" as const,
              message: err instanceof Error ? err.message : "Connection error to Steadfast API",
            },
          }))
        : Promise.resolve({
          ok: false as const,
          error: {
              code: modeConfig.isMock ? ("mock-mode" as const) : ("not-configured" as const),
              message: modeConfig.isMock
                ? modeConfig.reason || "Live Steadfast balance is unavailable in mock mode"
                : "Steadfast credentials are not configured",
            },
          }),
      courierService.getDiagnostics().catch(() => ({
        lastSyncAt: null,
        health: "healthy" as const,
        stats24h: { totalCalls: 0, errorCount: 0, successCount: 0 },
        recentErrors: [],
      })),
    ]);

    const steadfastStatus = providerList.find((p) => p.id === "steadfast");
    const pathaoStatus = providerList.find((p) => p.id === "pathao");

    const steadfastBalancePayload = {
      balance:
        steadfastBalance.ok && typeof steadfastBalance.balance === "number"
          ? steadfastBalance.balance
          : null,
      currency: (steadfastBalance.ok && steadfastBalance.currency) || "BDT",
      lastSyncedAt: steadfastBalance.ok ? new Date().toISOString() : null,
      error: !steadfastBalance.ok && steadfastBalance.error ? steadfastBalance.error.message : null,
      configured: isConfigured,
      mode: modeConfig.mode,
      isMock: modeConfig.isMock,
      simulated: modeConfig.isMock,
      modeReason: modeConfig.reason || null,
    };

    return NextResponse.json(
      {
        providers: {
          steadfast: {
            configured: Boolean(steadfastStatus?.configured),
            enabled: Boolean(steadfastStatus?.enabled),
            supported: true,
            label: steadfastStatus?.label || "Steadfast Courier",
            mode: modeConfig.mode,
            isMock: modeConfig.isMock,
            liveBookingEnabled: modeConfig.liveBookingEnabled,
            reason: modeConfig.reason || null,
          },
          pathao: {
            configured: false,
            enabled: false,
            supported: false,
            disabledReason: pathaoStatus?.disabledReason || "Integration coming soon",
            label: pathaoStatus?.label || "Pathao Courier",
          },
        },
        settings,
        webhooks: {
          // The webhook route accepts STEADFAST_WEBHOOK_TOKEN or
          // STEADFAST_WEBHOOK_SECRET — the indicator must match both.
          steadfast: Boolean(getServerConfig().courier.steadfastWebhookToken),
          pathao: false,
        },
        balances: {
          steadfast: steadfastBalancePayload,
        },
        diagnostics: {
          lastSyncAt: diagnostics.lastSyncAt,
          health: diagnostics.health,
          stats24h: diagnostics.stats24h,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
});
