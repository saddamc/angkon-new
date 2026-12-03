import { NextRequest, NextResponse } from "next/server";
import { getAttributionComparisonReport } from "@/server/meta/marketing/meta-ads";
import { MetaAdReportingLevel } from "@/models/MetaAdReport";
import { withAdminRoute } from "@/server/http";

export const dynamic = "force-dynamic";

export const GET = withAdminRoute(
  async (request: NextRequest, { tenantId }) => {
    const searchParams = request.nextUrl.searchParams;
    const today = new Date().toISOString().slice(0, 10);
    const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);

    const since = searchParams.get("since") || thirtyDaysAgo;
    const until = searchParams.get("until") || today;
    const rawLevel = searchParams.get("level") || "campaign";
    const level: MetaAdReportingLevel =
      rawLevel === "adset" || rawLevel === "ad" || rawLevel === "account" ? rawLevel : "campaign";

    const report = await getAttributionComparisonReport({
      since,
      until,
      level,
      tenantId,
    });

    return NextResponse.json({
      ok: true,
      tenantId,
      report,
    });
  },
  {
    superAdminOnly: true,
    requireMetaSuite: true,
    autoConnectDb: false,
    defaultErrorMessage: "Error generating attribution comparison",
  }
);
