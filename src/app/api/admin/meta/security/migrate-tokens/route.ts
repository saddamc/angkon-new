import { NextRequest, NextResponse } from "next/server";
import { migrateAllMetaTokensAtRest } from "@/server/migrations/migrate-tokens-at-rest";
import { withAdminRoute } from "@/server/http";

export const dynamic = "force-dynamic";

export const POST = withAdminRoute(
  async (_request: NextRequest, { tenantId }) => {
    const summary = await migrateAllMetaTokensAtRest(tenantId);

    return NextResponse.json({
      success: true,
      summary,
    });
  },
  {
    superAdminOnly: true,
    requireMetaSuite: true,
    autoConnectDb: false,
    defaultErrorMessage: "Token encryption migration failed",
  }
);
