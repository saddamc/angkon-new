import { NextResponse } from "next/server";
import { withAdminRoute } from "@/server/http";
import { getRedxAreas } from "@/server/courier/providers/redx";

export const dynamic = "force-dynamic";

export const GET = withAdminRoute(
  async () => {
    const res = await getRedxAreas();
    if (!res.ok) {
      return NextResponse.json({ error: res.error.message }, { status: 502 });
    }
    return NextResponse.json({ items: res.items });
  },
  { autoConnectDb: false, defaultErrorMessage: "Could not load RedX areas." }
);
