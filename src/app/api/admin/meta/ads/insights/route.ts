import { NextRequest, NextResponse } from "next/server";
import {
  fetchMetaDailyInsights,
  importMetaHistoricalInsights,
} from "@/server/meta/marketing/meta-ads";
import { MetaAdReportingLevel } from "@/models/MetaAdReport";
import { withAdminRoute } from "@/server/http";

export const dynamic = "force-dynamic";

function normalizeLevel(raw: unknown): MetaAdReportingLevel {
  return raw === "adset" || raw === "ad" || raw === "account" ? raw : "campaign";
}

function defaultRange() {
  const today = new Date().toISOString().slice(0, 10);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  return { today, thirtyDaysAgo };
}

export const GET = withAdminRoute(
  async (request: NextRequest, { tenantId }) => {
    try {
      const searchParams = request.nextUrl.searchParams;
      const { today, thirtyDaysAgo } = defaultRange();
      const since = searchParams.get("since") || thirtyDaysAgo;
      const until = searchParams.get("until") || today;
      const level = normalizeLevel(searchParams.get("level"));
      const adAccountId = searchParams.get("adAccountId") || undefined;

      const insights = await fetchMetaDailyInsights({
        since,
        until,
        level,
        adAccountId,
        tenantId,
      });

      return NextResponse.json({
        ok: true,
        tenantId,
        level,
        since,
        until,
        count: insights.length,
        insights,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Error loading Meta insights";
      return NextResponse.json({ ok: false, error: message }, { status: 400 });
    }
  },
  { superAdminOnly: true, requireMetaSuite: true, autoConnectDb: false }
);

export const POST = withAdminRoute(
  async (request: NextRequest, { tenantId }) => {
    try {
      const body = await request.json().catch(() => ({}));
      const { today, thirtyDaysAgo } = defaultRange();

      const since = body.since || thirtyDaysAgo;
      const until = body.until || today;
      const level = normalizeLevel(body.level);

      const result = await importMetaHistoricalInsights({
        since,
        until,
        level,
        tenantId,
      });

      return NextResponse.json({
        ok: true,
        tenantId,
        level,
        message: `Successfully imported ${result.importedCount} historical records from Meta Marketing API.`,
        importedCount: result.importedCount,
        totalSpend: result.totalSpend,
        jobId: result.jobId,
        status: result.status,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Error importing Meta insights";
      return NextResponse.json({ ok: false, error: message }, { status: 400 });
    }
  },
  { superAdminOnly: true, requireMetaSuite: true, autoConnectDb: false }
);
