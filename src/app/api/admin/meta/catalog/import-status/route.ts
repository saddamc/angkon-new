import { NextRequest, NextResponse } from "next/server";
import { checkFeedImportStatus } from "@/server/meta/catalog/meta-feed-monitoring";
import { withAdminRoute } from "@/server/http";

export const dynamic = "force-dynamic";

const handleImportStatus = withAdminRoute(
  async (_request: NextRequest, { tenantId }) => {
    const result = await checkFeedImportStatus({ tenantId });

    return NextResponse.json(result, {
      status: result.ok ? 200 : 400,
      headers: { "Cache-Control": "no-store, no-cache, must-revalidate" },
    });
  },
  {
    superAdminOnly: true,
    requireMetaSuite: true,
    autoConnectDb: false,
    defaultErrorMessage: "Failed to fetch feed import status",
  }
);

export const GET = handleImportStatus;
export const POST = handleImportStatus;
