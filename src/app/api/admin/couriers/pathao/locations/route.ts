import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withAdminRoute, parseSearchParams, Errors } from "@/server/http";
import { getPathaoAreas, getPathaoCities, getPathaoZones } from "@/server/courier/providers/pathao";

export const dynamic = "force-dynamic";

const pathaoQuerySchema = z.object({
  type: z.string().trim().optional().default("cities"),
  cityId: z.coerce.number().int().optional().default(0),
  zoneId: z.coerce.number().int().optional().default(0),
});

export const GET = withAdminRoute(
  async (request: NextRequest) => {
    const { type, cityId, zoneId } = parseSearchParams(request, pathaoQuerySchema);

    if (type === "cities") {
      const res = await getPathaoCities();
      if (!res.ok) return NextResponse.json({ error: res.error.message }, { status: 502 });
      return NextResponse.json({ items: res.items });
    }

    if (type === "zones") {
      if (!cityId) throw Errors.badRequest("cityId is required");
      const res = await getPathaoZones(cityId);
      if (!res.ok) return NextResponse.json({ error: res.error.message }, { status: 502 });
      return NextResponse.json({ items: res.items });
    }

    if (type === "areas") {
      if (!zoneId) throw Errors.badRequest("zoneId is required");
      const res = await getPathaoAreas(zoneId);
      if (!res.ok) return NextResponse.json({ error: res.error.message }, { status: 502 });
      return NextResponse.json({ items: res.items });
    }

    throw Errors.badRequest("Invalid type parameter");
  },
  { autoConnectDb: false, defaultErrorMessage: "Could not load Pathao locations." }
);
