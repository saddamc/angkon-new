import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/server/db/mongodb";
import { Product } from "@/models/Product";
import { ProductDailyCount } from "@/models/ProductDailyCount";
import { getAppEnvironment } from "@/server/env/app-environment";
import { clientIp, hashIp, rateLimitProgressive, createRateLimitResponse } from "@/server/security/rate-limit";
import { normalizeMetaProductId } from "@/lib/meta/meta-product-id";
import { toUTCDateString } from "@/server/meta/analytics-period";

export const dynamic = "force-dynamic";

/**
 * Adds one to a product's daily total for a visitor who turned Meta cookies off.
 * Stores the product and the day only, never who it was, and sends nothing to Meta.
 */
export async function POST(request: NextRequest) {
  // A local copy (next dev) shares the live database: never count its visits.
  if (getAppEnvironment() === "development") {
    return NextResponse.json({ success: true, silenced: true, reason: "development" });
  }
  if (!request.headers.get("origin") && !request.headers.get("referer")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const limit = await rateLimitProgressive(`product-counts:ip:${hashIp(clientIp(request))}`, 60, 60).catch(() => null);
    if (limit && !limit.allowed) return createRateLimitResponse(limit, "Too many requests. Please slow down.");

    const rawBody = await request.text().catch(() => "");
    if (rawBody.length > 512) return NextResponse.json({ error: "Payload too large" }, { status: 413 });
    let body: { kind?: unknown; productId?: unknown } | null = null;
    try {
      body = JSON.parse(rawBody);
    } catch {
      body = null;
    }

    const field = body?.kind === "view" ? "views" : body?.kind === "cart" ? "cartAdds" : null;
    const productId = Number(normalizeMetaProductId(body?.productId));
    if (!field || !productId) return NextResponse.json({ error: "Invalid count" }, { status: 400 });

    await connectToDatabase();
    if (!(await Product.exists({ id: productId }))) {
      return NextResponse.json({ error: "Unknown product" }, { status: 404 });
    }
    await ProductDailyCount.updateOne(
      { productId, day: toUTCDateString(new Date()) },
      { $inc: { [field]: 1 } },
      { upsert: true }
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    console.warn("[Product counts] Could not count:", error);
    return NextResponse.json({ error: "Count failed" }, { status: 500 });
  }
}
