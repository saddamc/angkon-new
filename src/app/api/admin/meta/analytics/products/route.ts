import { NextRequest, NextResponse } from "next/server";
import { Product } from "@/models/Product";
import { Order } from "@/models/Order";
import { MetaEventLog } from "@/models/MetaEventLog";
import { ProductDailyCount } from "@/models/ProductDailyCount";
import { withAdminRoute } from "@/server/http";
import {
  getAnalyticsPeriodRange,
  isInvalidAnalyticsOrderStatus,
  normalizeProductAnalyticsPeriod,
  toUTCDateString,
  type ProductAnalyticsPeriod,
} from "@/server/meta/analytics-period";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export type AnalyticsPeriod = ProductAnalyticsPeriod;

export type ProductQuadrant =
  | "HERO_WINNER"
  | "EMERGING_SIGNAL"
  | "HIDDEN_GEM"
  | "HIGH_ABANDONMENT"
  | "SLOW_MOVER";

export interface ProductPerformanceItem {
  id: number;
  name: string;
  slug: string;
  sku: string;
  category: string;
  price: number;
  regularPrice: number;
  salePrice: number;
  onSale: boolean;
  stockStatus: "instock" | "outofstock" | "onbackorder" | string;
  stockQuantity: number | null;
  image: string;
  views: number;
  cartAdds: number;
  orders: number;
  unitsSold: number;
  revenue: number;
  conversionRate: number;
  cartDropoffRate: number;
  quadrant: ProductQuadrant;
  quadrantLabel: string;
  actionRecommendation: string;
}

export const GET = withAdminRoute(
  async (request: NextRequest) => {
    const period = normalizeProductAnalyticsPeriod(request.nextUrl.searchParams.get("period"));
    const startDate = period === "all" ? null : getAnalyticsPeriodRange(period).start;

    const rawProducts = await Product.find({})
      .select("id name slug price regular_price sale_price on_sale stock_status stock_quantity sku images categories")
      .lean();

    const orderQuery: Record<string, unknown> = {};
    if (startDate) {
      orderQuery.createdAt = { $gte: startDate };
    }

    const rawOrders = await Order.find(orderQuery)
      .select("items total orderStatus paymentStatus createdAt")
      .lean();

    const validOrders = rawOrders.filter((o) => !isInvalidAnalyticsOrderStatus(o.orderStatus));

    const orderStatsByProduct: Record<
      number,
      { ordersCount: number; unitsSold: number; revenue: number }
    > = {};

    for (const ord of validOrders) {
      if (Array.isArray(ord.items)) {
        for (const item of ord.items) {
          const pid = Number(item.productId);
          if (!Number.isFinite(pid)) continue;
          if (!orderStatsByProduct[pid]) {
            orderStatsByProduct[pid] = { ordersCount: 0, unitsSold: 0, revenue: 0 };
          }
          const qty = Number(item.quantity) || 1;
          const price = Number(item.price) || 0;
          orderStatsByProduct[pid].ordersCount += 1;
          orderStatsByProduct[pid].unitsSold += qty;
          orderStatsByProduct[pid].revenue += price * qty;
        }
      }
    }

    const telemetryQuery: Record<string, unknown> = {
      eventName: { $in: ["ViewContent", "AddToCart"] },
      // Every event is logged twice, once per channel. Count the browser copy only.
      source: "browser",
    };
    if (startDate) {
      telemetryQuery.createdAt = { $gte: startDate };
    }

    const rawTelemetry = await MetaEventLog.find(telemetryQuery)
      .select("eventName parameters")
      .lean();

    const telemetryByProduct: Record<number, { views: number; cartAdds: number }> = {};

    for (const log of rawTelemetry) {
      const params = (log.parameters || {}) as Record<string, unknown>;
      const contentIds = Array.isArray(params.content_ids)
        ? params.content_ids
        : typeof params.content_id === "string" || typeof params.content_id === "number"
          ? [params.content_id]
          : [];

      for (const rawId of contentIds) {
        const pid = Number(String(rawId).replace(/^wc_post_/, ""));
        if (!Number.isFinite(pid)) continue;
        if (!telemetryByProduct[pid]) {
          telemetryByProduct[pid] = { views: 0, cartAdds: 0 };
        }
        if (log.eventName === "ViewContent") {
          telemetryByProduct[pid].views += 1;
        } else if (log.eventName === "AddToCart") {
          telemetryByProduct[pid].cartAdds += 1;
        }
      }
    }

    // Visitors who turned Meta cookies off are only in these anonymous daily totals.
    const dailyCounts = await ProductDailyCount.find(startDate ? { day: { $gte: toUTCDateString(startDate) } } : {})
      .select("productId views cartAdds")
      .lean();
    for (const row of dailyCounts) {
      const total = (telemetryByProduct[row.productId] ??= { views: 0, cartAdds: 0 });
      total.views += row.views || 0;
      total.cartAdds += row.cartAdds || 0;
    }

    const productItems: ProductPerformanceItem[] = rawProducts.map((p) => {
      const pid = Number(p.id);
      const ordersData = orderStatsByProduct[pid] || { ordersCount: 0, unitsSold: 0, revenue: 0 };
      const telemetryData = telemetryByProduct[pid] || { views: 0, cartAdds: 0 };

      const views = Math.max(telemetryData.views, ordersData.ordersCount);
      const cartAdds = Math.max(telemetryData.cartAdds, ordersData.ordersCount);
      const orders = ordersData.ordersCount;
      const unitsSold = ordersData.unitsSold;
      const revenue = ordersData.revenue;

      const conversionRate = views > 0 ? Number(((orders / views) * 100).toFixed(1)) : 0;
      const cartDropoffRate =
        cartAdds > 0
          ? Number((Math.max(0, (cartAdds - orders) / cartAdds) * 100).toFixed(1))
          : 0;

      const primaryImage =
        Array.isArray(p.images) && p.images.length > 0 && typeof p.images[0].src === "string"
          ? p.images[0].src
          : "";

      const categoryName =
        Array.isArray(p.categories) && p.categories.length > 0 && typeof p.categories[0].name === "string"
          ? p.categories[0].name
          : "Apparel";

      const numericPrice = Number(p.price) || Number(p.regular_price) || 0;
      const regularPrice = Number(p.regular_price) || numericPrice;
      const salePrice = Number(p.sale_price) || numericPrice;

      return {
        id: pid,
        name: p.name || `Product #${pid}`,
        slug: p.slug || String(pid),
        sku: p.sku || `ANK-${pid}`,
        category: categoryName,
        price: numericPrice,
        regularPrice,
        salePrice,
        onSale: Boolean(p.on_sale),
        stockStatus: p.stock_status || "instock",
        stockQuantity: typeof p.stock_quantity === "number" ? p.stock_quantity : null,
        image: primaryImage,
        views,
        cartAdds,
        orders,
        unitsSold,
        revenue,
        conversionRate,
        cartDropoffRate,
        quadrant: "SLOW_MOVER",
        quadrantLabel: "Slow Mover",
        actionRecommendation: "",
      };
    });

    productItems.sort((a, b) => b.revenue - a.revenue || b.orders - a.orders || b.views - a.views);

    for (const item of productItems) {
      if (item.orders >= 5 && item.conversionRate >= 1.5) {
        item.quadrant = "HERO_WINNER";
        item.quadrantLabel = "Hero Winner (Proven N≥5)";
        item.actionRecommendation = "Statistically validated winner (≥5 orders). Scale budget in Meta Advantage+ Dynamic Ads and homepage features.";
      } else if (item.orders >= 1 && item.orders < 5) {
        item.quadrant = "EMERGING_SIGNAL";
        item.quadrantLabel = "Early Signal (Sample N<5)";
        item.actionRecommendation = `Early customer interest (${item.orders} verified order${item.orders > 1 ? "s" : ""}, ৳${item.revenue.toLocaleString()}). Requires minimum 5 orders before declaring a winner in Advantage+. Test with modest budget ($5–$10/day).`;
      } else if (item.cartAdds >= 3 && item.orders === 0) {
        item.quadrant = "HIGH_ABANDONMENT";
        item.quadrantLabel = "High Cart Abandonment";
        item.actionRecommendation = "Shoppers add this to cart but abandon checkout. Audit shipping fees, payment gateway trust badges, or test dynamic discount retargeting.";
      } else if (item.views >= 30 && item.orders === 0) {
        item.quadrant = "HIGH_ABANDONMENT";
        item.quadrantLabel = "High Drop-Off";
        item.actionRecommendation = "Healthy browsing traffic (≥30 views) but zero purchases. Audit product imagery, sizing details, or compare competitor pricing.";
      } else if (item.orders === 0 && item.views < 20) {
        item.quadrant = "SLOW_MOVER";
        item.quadrantLabel = "Testing / Low Traffic";
        item.actionRecommendation = "Low exposure (<20 views). Do not spend dedicated ad budget yet; drive initial organic traffic via social posts or bundles.";
      } else {
        item.quadrant = "SLOW_MOVER";
        item.quadrantLabel = "Unproven Product";
        item.actionRecommendation = "Awaiting sufficient visitor telemetry and conversion signals.";
      }
    }

    const heroWinnersCount = productItems.filter((p) => p.quadrant === "HERO_WINNER").length;
    const emergingSignalsCount = productItems.filter((p) => p.quadrant === "EMERGING_SIGNAL").length;
    const hiddenGemsCount = emergingSignalsCount;
    const highAbandonmentCount = productItems.filter((p) => p.quadrant === "HIGH_ABANDONMENT").length;
    const slowMoversCount = productItems.filter((p) => p.quadrant === "SLOW_MOVER").length;
    const totalCatalogRevenue = productItems.reduce((acc, p) => acc + p.revenue, 0);
    const avgConversion =
      productItems.reduce((acc, p) => acc + p.conversionRate, 0) / (productItems.length || 1);

    return NextResponse.json({
      ok: true,
      period,
      summary: {
        totalCatalogProducts: productItems.length,
        heroWinnersCount,
        emergingSignalsCount,
        hiddenGemsCount,
        highAbandonmentCount,
        slowMoversCount,
        totalCatalogRevenue,
        averageConversionRate: Number(avgConversion.toFixed(1)),
      },
      products: productItems,
    });
  },
  {
    superAdminOnly: true,
    requireMetaSuite: true,
    defaultErrorMessage: "Error analyzing product performance",
  }
);
