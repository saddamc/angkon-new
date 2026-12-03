import { NextRequest, NextResponse } from "next/server";
import {
  getCatalogFeedDiagnostics,
  getMetaCatalogSettings,
  getPublicMetaCatalogSettings,
  probeProductionFeed,
} from "@/server/meta/catalog/meta-catalog";
import { withAdminRoute } from "@/server/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = withAdminRoute(
  async (request: NextRequest, { tenantId }) => {
    const probeRequested = ["1", "true", "yes"].includes(
      (request.nextUrl.searchParams.get("probe") || "").toLowerCase()
    );

    const [diagnostics, catalogSettings] = await Promise.all([
      getCatalogFeedDiagnostics({
        requestOrigin: request.nextUrl.origin,
      }),
      getMetaCatalogSettings(tenantId),
    ]);

    const production = probeRequested
      ? await probeProductionFeed(diagnostics.productionFeedUrl)
      : null;

    return NextResponse.json(
      {
        diagnostics,
        catalog: getPublicMetaCatalogSettings(catalogSettings),
        production,
        metaStatus: {
          catalogConnection: {
            state: getPublicMetaCatalogSettings(catalogSettings).connectionState,
            label: getPublicMetaCatalogSettings(catalogSettings).connectionLabel,
            detail: getPublicMetaCatalogSettings(catalogSettings).connectionDetail,
          },
          lastSuccessfulMetaFetch: {
            available: false,
            value: null,
            detail:
              "Meta does not expose a catalog import timestamp to ANGKON without an authorized Catalog API connection. This feed being served does not mean Meta has imported it.",
          },
          productImportErrors: {
            localValidationAvailable: true,
            metaImportErrorsAvailable: false,
            detail:
              "Local feed validation errors are shown below. Meta-side product import errors are only visible in Commerce Manager or through an authorized Catalog API connection.",
          },
        },
      },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  },
  {
    superAdminOnly: true,
    requireMetaSuite: true,
    autoConnectDb: false,
    defaultErrorMessage: "Failed to generate catalog diagnostics",
  }
);
