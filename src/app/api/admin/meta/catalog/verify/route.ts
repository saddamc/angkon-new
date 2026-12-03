import { NextRequest, NextResponse } from "next/server";
import {
  getMetaCatalogSettings,
  getPublicMetaCatalogSettings,
  recordCatalogVerification,
  verifyCatalogApiAccess,
} from "@/server/meta/catalog/meta-catalog";
import { verifyAndConnectCatalog } from "@/server/meta/catalog/meta-catalog-connection";
import { withAdminRoute } from "@/server/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const POST = withAdminRoute(
  async (_request: NextRequest, { tenantId }) => {
    const settings = await getMetaCatalogSettings(tenantId, true);

    if (!settings.catalogId || !settings.catalogApiToken) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Meta Catalog API verification requires both a Catalog ID and a dedicated catalog_management access token. Scheduled feed setup does not need either.",
          settings: getPublicMetaCatalogSettings(settings),
        },
        { status: 400 }
      );
    }

    const stage2Result = await verifyAndConnectCatalog({
      tenantId,
      catalogId: settings.catalogId,
      businessId: settings.businessId,
      accessToken: settings.catalogApiToken,
    });

    const verification = await verifyCatalogApiAccess(
      settings.catalogId,
      settings.catalogApiToken
    );

    const saved = await recordCatalogVerification(tenantId, {
      ok: stage2Result.ok && verification.ok,
      catalogName: stage2Result.catalogName || verification.catalogName,
      productCount:
        stage2Result.productCount !== undefined
          ? stage2Result.productCount
          : verification.productCount,
      error: stage2Result.error || verification.error,
    });

    return NextResponse.json(
      {
        ok: stage2Result.ok && verification.ok,
        verification: {
          ...verification,
          error: stage2Result.error || verification.error,
        },
        stage2: stage2Result,
        settings: getPublicMetaCatalogSettings(saved),
      },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  },
  {
    superAdminOnly: true,
    requireMetaSuite: true,
    autoConnectDb: false,
    defaultErrorMessage: "Failed to verify Meta Catalog API access",
  }
);
