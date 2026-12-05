import { NextResponse } from "next/server";
import { isMetaSuiteEnabled } from "@/server/auth/admin-auth";
import { getServerConfig } from "@/server/env/config";
import { withAdminRoute } from "@/server/http";
import {
  getProviderConfigSummary,
  getCourierModeConfig,
} from "@/server/courier";
import {
  isSslcommerzConfigured,
  isSslcommerzLive,
  isSslcommerzLiveReady,
} from "@/server/payments/config/sslcommerz";
import { getPixelSettings } from "@/server/meta/pixel/pixel-settings";
import { getLastLiveGatewayResult } from "@/server/payments/services/last-live-gateway-result";
import { describeSslcommerzStatus } from "@/server/payments/utils/describe-gateway-status";

export const dynamic = "force-dynamic";

type IntegrationState = "connected" | "sandbox" | "live" | "not-configured" | "disabled" | "error";

interface IntegrationCard {
  id: string;
  name: string;
  category: string;
  description: string;
  state: IntegrationState;
  detail: string;
  href: string | null;
  actionLabel: string | null;
  /** Configuration requires a super administrator. */
  restricted?: boolean;
}

// GET /api/admin/integrations/status — configuration state only. Never secrets.
export const GET = withAdminRoute(
  async (_request, auth) => {
    const providers = getProviderConfigSummary();
    const courierMode = getCourierModeConfig();
    const canConfigure = true;

  const sslConfigured = isSslcommerzConfigured();
  const sslLive = isSslcommerzLive();
  const sslLiveReady = isSslcommerzLiveReady();
  const sslStatus = describeSslcommerzStatus({
    configured: sslConfigured,
    live: sslLive,
    liveReady: sslLiveReady,
    lastLive: sslConfigured && sslLive ? await getLastLiveGatewayResult() : null,
  });

  let pixelSettings: Awaited<ReturnType<typeof getPixelSettings>> | null = null;
  try {
    pixelSettings = await getPixelSettings(auth.tenantId);
  } catch {
    pixelSettings = null;
  }

  const cfg = getServerConfig();
  const envPixelId = cfg.meta.pixelId;
  const dbPixelId = (pixelSettings?.pixelId || "").trim();
  const isMockPixel = dbPixelId.startsWith("DEV_MOCK_");
  const pixelId = (!isMockPixel && dbPixelId) || envPixelId || dbPixelId;
  const capiToken =
    Boolean(cfg.meta.capiAccessToken) ||
    Boolean((pixelSettings?.capiAccessToken || "").trim());
  const resendKey = cfg.email.resendApiKey;
  const emailFrom = cfg.email.from;
  const cloudinary =
    Boolean(cfg.cloudinary.cloudName) && Boolean(cfg.cloudinary.apiKey);
  const databaseUrl = Boolean(cfg.mongo.uri);
  const cronSecret = Boolean(cfg.security.rawCronSecret);
  const metaSuiteEnabled = isMetaSuiteEnabled();

  const integrations: IntegrationCard[] = [
    {
      id: "sslcommerz",
      name: "SSLCOMMERZ",
      category: "Payments",
      description: "Card, mobile banking and net-banking checkout with server-side validation.",
      state: sslStatus.state,
      detail: sslStatus.detail,
      href: "/admin/settings?tab=checkout",
      actionLabel: "Payment settings",
      restricted: !canConfigure,
    },
    {
      id: "cod",
      name: "Cash on Delivery",
      category: "Payments",
      description: "Collect cash at the door with courier settlement tracking.",
      state: "connected",
      detail: "Enabled at checkout",
      href: "/admin/settings?tab=checkout",
      actionLabel: "Checkout settings",
    },
    {
      id: "steadfast",
      name: "Steadfast Courier",
      category: "Courier",
      description: "Primary delivery partner — booking, tracking and COD settlement.",
      state: !providers.steadfast?.configured
        ? "not-configured"
        : courierMode.mode !== "live"
          ? "sandbox"
          : courierMode.liveBookingEnabled && courierMode.hasCredentials
            ? "live"
            : "error",
      detail: !providers.steadfast?.configured
        ? "API key / secret missing"
        : courierMode.mode !== "live"
          ? "Mock mode (no real parcels booked)"
          : courierMode.liveBookingEnabled && courierMode.hasCredentials
            ? "Live bookings enabled"
            : courierMode.reason || "Live mode is set, but booking is blocked",
      href: "/admin/settings?tab=courier",
      actionLabel: "Courier settings",
      restricted: !canConfigure,
    },
    {
      id: "pathao",
      name: "Pathao Courier",
      category: "Courier",
      description: "Secondary delivery partner — planned integration.",
      state: providers.pathao?.configured ? "sandbox" : "disabled",
      detail: providers.pathao?.configured
        ? "Credentials configured"
        : "Planned for a future release",
      href: null,
      actionLabel: null,
    },
    {
      id: "redx",
      name: "RedX",
      category: "Courier",
      description: "Secondary delivery partner — planned integration.",
      state: providers.redx?.configured ? "sandbox" : "disabled",
      detail: providers.redx?.configured
        ? "Credentials configured"
        : "Planned for a future release",
      href: null,
      actionLabel: null,
    },
    {
      id: "meta-pixel",
      name: "Meta Pixel",
      category: "Marketing",
      description: "Browser-side conversion tracking for ads and catalog remarketing.",
      state: !pixelId
        ? "not-configured"
        : pixelId.startsWith("DEV_MOCK_")
          ? "sandbox"
          : pixelSettings && !pixelSettings.enabled && !envPixelId
            ? "disabled"
            : "connected",
      detail: !pixelId
        ? "Pixel ID missing"
        : pixelId.startsWith("DEV_MOCK_")
          ? `Dev mock (${pixelId.slice(0, 14)}…)`
          : `Pixel ${pixelId.slice(0, 6)}… configured`,
      href: "/admin/meta/settings",
      actionLabel: "Pixel settings",
    },
    {
      id: "meta-capi",
      name: "Conversions API",
      category: "Marketing",
      description: "Server-side purchase events with deduplication and retry queue.",
      state: capiToken ? "connected" : "not-configured",
      detail: capiToken ? "Access token configured" : "Access token missing",
      href: "/admin/meta/conversions-api",
      actionLabel: "CAPI console",
    },
    {
      id: "meta-suite",
      name: "Meta Marketing Suite",
      category: "Marketing",
      description: "Catalog feed, ads reporting and events manager.",
      state: metaSuiteEnabled ? "connected" : "disabled",
      detail: metaSuiteEnabled ? "Available for super admins" : "Disabled by environment flag",
      href: metaSuiteEnabled ? "/admin/meta" : null,
      actionLabel: metaSuiteEnabled ? "Open suite" : null,
    },
    {
      id: "email",
      name: "Email (Resend)",
      category: "Messaging",
      description: "Order confirmations, invoices and verification codes.",
      state: resendKey ? "connected" : "not-configured",
      detail: resendKey
        ? `Sending as ${emailFrom || "ANGKON Orders <orders@angkon.net>"}`
        : "RESEND_API_KEY missing",
      href: "/admin/settings?tab=notifications",
      actionLabel: "Notification settings",
    },
    {
      id: "cloudinary",
      name: "Cloudinary",
      category: "Media",
      description: "Product image upload, optimisation and delivery CDN.",
      state: cloudinary ? "connected" : "not-configured",
      detail: cloudinary ? "Cloud + API key configured" : "Cloud name or API key missing",
      href: "/admin/products",
      actionLabel: "Manage products",
    },
    {
      id: "mongodb",
      name: "MongoDB Atlas",
      category: "Platform",
      description: "Primary datastore for orders, payments, inventory and settings.",
      state: databaseUrl ? "connected" : "not-configured",
      detail: databaseUrl ? "Connection string configured" : "DATABASE_URL missing",
      href: null,
      actionLabel: null,
    },
    {
      id: "cron",
      name: "Payment Reconciliation",
      category: "Platform",
      description: "Scheduled IPN/queue reconciliation protected by a cron secret.",
      state: cronSecret ? "connected" : "not-configured",
      detail: cronSecret ? "CRON_SECRET configured" : "CRON_SECRET missing",
      href: "/admin/payments",
      actionLabel: "Payment attempts",
    },
  ];

  const summary = {
    total: integrations.length,
    connected: integrations.filter((i) => i.state === "connected" || i.state === "live").length,
    sandbox: integrations.filter((i) => i.state === "sandbox").length,
    needsAttention: integrations.filter(
      (i) => i.state === "not-configured" || i.state === "disabled" || i.state === "error"
    ).length,
  };

    return NextResponse.json(
      { integrations, summary },
      { headers: { "Cache-Control": "no-store" } }
    );
  },
  { superAdminOnly: true, autoConnectDb: false }
);
