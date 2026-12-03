import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getPixelSettings,
  savePixelSettings,
  getPublicAdminPixelSettings,
  getDurablePixelEvents,
  type PixelSettings,
} from "@/server/meta/pixel/pixel-settings";
import { withAdminRoute, parseJsonBody, Errors } from "@/server/http";

const pixelSettingsUpdateSchema = z
  .object({
    pixelId: z.string().optional(),
    adAccountId: z.string().optional(),
    capiAccessToken: z.string().optional(),
    enabled: z.boolean().optional(),
  })
  .passthrough();

export const GET = withAdminRoute(
  async (_request, auth) => {
    const settings = await getPixelSettings(auth.tenantId);
    const durable = await getDurablePixelEvents(auth.tenantId, 100);
    const safeSettings = getPublicAdminPixelSettings(settings, durable.events);

    return NextResponse.json(safeSettings, {
      headers: { "Cache-Control": "no-store, no-cache, must-revalidate" },
    });
  },
  { superAdminOnly: true, requireMetaSuite: true, autoConnectDb: false }
);

export const POST = withAdminRoute(
  async (request, auth) => {
    const body = (await parseJsonBody(request, pixelSettingsUpdateSchema)) as Partial<PixelSettings>;

    if (body.pixelId !== undefined) {
      const cleanId = String(body.pixelId).trim();
      if (cleanId && !/^\d{10,25}$/.test(cleanId)) {
        throw Errors.badRequest(
          "Invalid Meta Pixel / Dataset ID. Pixel IDs consist of 10 to 25 numeric digits."
        );
      }
    }

    if (body.adAccountId !== undefined) {
      const cleanAdAcc = String(body.adAccountId).trim();
      if (cleanAdAcc && !/^(act_)?\d{6,25}$/.test(cleanAdAcc)) {
        throw Errors.badRequest(
          "Invalid Meta Ad Account ID. Format should be numeric or act_123456789."
        );
      }
    }

    if (body.capiAccessToken !== undefined) {
      const cleanToken = String(body.capiAccessToken).trim();
      if (
        cleanToken &&
        (cleanToken.startsWith("{") ||
          cleanToken.startsWith("[") ||
          cleanToken.includes('"event_name"'))
      ) {
        throw Errors.badRequest(
          "Invalid Conversions API Access Token. You pasted sample JSON payload data instead of a Meta Access Token. Meta tokens start with 'EAA' (generated in Meta Events Manager > Settings > Conversions API)."
        );
      }
    }

    // Guard: Prevent turning on tracking when pixelId is missing or cleared
    const current = await getPixelSettings(auth.tenantId);
    const effectivePixelId =
      body.pixelId !== undefined ? String(body.pixelId).trim() : current.pixelId?.trim() || "";

    if (body.enabled === true && !effectivePixelId) {
      throw Errors.badRequest("Cannot enable tracking without a valid Meta Pixel / Dataset ID.");
    }

    const saved = await savePixelSettings(body, auth.tenantId);
    const durable = await getDurablePixelEvents(auth.tenantId, 100);
    const safeSettings = getPublicAdminPixelSettings(saved, durable.events);

    return NextResponse.json({ success: true, settings: safeSettings });
  },
  { superAdminOnly: true, requireMetaSuite: true, autoConnectDb: false }
);
