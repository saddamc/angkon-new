import { NextRequest, NextResponse } from "next/server";
import { Settings } from "@/models/Settings";
import { MetaAdImportJob } from "@/models/MetaAdImportJob";
import {
  getPublicMetaMarketingSettings,
  getMetaMarketingSettings,
} from "@/server/meta/marketing/meta-marketing-settings";
import { verifyAdAccountCredentials } from "@/server/meta/marketing/meta-marketing-api";
import { withAdminRoute } from "@/server/http";

export const dynamic = "force-dynamic";

export const GET = withAdminRoute(
  async (request: NextRequest, { tenantId }) => {
    const verify = request.nextUrl.searchParams.get("verify") === "true";

    const [bizDoc, lastJob] = await Promise.all([
      Settings.findOne({ tenantId, key: "meta_business_portfolio" }).lean(),
      MetaAdImportJob.findOne({ tenantId, status: "completed" })
        .sort({ completedAt: -1, createdAt: -1 })
        .lean(),
    ]);

    const bizVal = (bizDoc?.value as Record<string, unknown>) || {};
    const businessId = String(bizVal.businessId || "1646756900434912");
    const lastSyncAt = lastJob?.completedAt ? new Date(lastJob.completedAt).toISOString() : null;

    const publicSettings = await getPublicMetaMarketingSettings(tenantId);

    if (verify && publicSettings.hasAccessToken && publicSettings.adAccountId) {
      const fullSettings = await getMetaMarketingSettings(tenantId);
      try {
        const verified = await verifyAdAccountCredentials({
          adAccountId: fullSettings.adAccountId,
          token: fullSettings.accessToken,
          tenantId,
        });

        const refreshed = await getPublicMetaMarketingSettings(tenantId);
        return NextResponse.json({
          ok: true,
          tenantId,
          settings: refreshed,
          businessId,
          marketingApiVersion: "v22.0",
          permissionScope: "ads_read, ads_management",
          lastSyncAt,
          verifiedAccount: verified,
        });
      } catch (err) {
        const refreshed = await getPublicMetaMarketingSettings(tenantId);
        return NextResponse.json({
          ok: false,
          tenantId,
          settings: refreshed,
          businessId,
          marketingApiVersion: "v22.0",
          permissionScope: "ads_read, ads_management",
          lastSyncAt,
          error: err instanceof Error ? err.message : "Verification failed",
        });
      }
    }

    return NextResponse.json({
      ok: true,
      tenantId,
      settings: publicSettings,
      businessId,
      marketingApiVersion: "v22.0",
      permissionScope: "ads_read, ads_management",
      lastSyncAt,
    });
  },
  {
    superAdminOnly: true,
    requireMetaSuite: true,
    defaultErrorMessage: "Error retrieving ad account status",
  }
);
