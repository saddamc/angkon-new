import { NextRequest, NextResponse } from "next/server";
import Order from "@/models/Order";
import Product from "@/models/Product";
import { MetaAdReport } from "@/models/MetaAdReport";
import { withAdminRoute } from "@/server/http";
import {
  getAnalyticsPeriodRange,
  isInvalidAnalyticsOrderStatus,
  normalizeAnalyticsPeriod,
  toUTCDateString,
} from "@/server/meta/analytics-period";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = withAdminRoute(
  async (request: NextRequest, { tenantId }) => {
    const period = normalizeAnalyticsPeriod(request.nextUrl.searchParams.get("period"));
    const { start, label } = getAnalyticsPeriodRange(period);

    // ── Fetch orders in the period ──────────────────────────────────────────
    const periodOrders = await Order.find({ createdAt: { $gte: start } })
      .select("total shippingFee paymentStatus orderStatus customer createdAt")
      .lean();

    const validOrders = periodOrders.filter((o) => !isInvalidAnalyticsOrderStatus(o.orderStatus));
    const cancelledOrders = periodOrders.filter((o) => isInvalidAnalyticsOrderStatus(o.orderStatus));

    const totalRevenue = validOrders.reduce((sum, o) => sum + (o.total ?? 0), 0);
    const totalOrders = validOrders.length;
    const aov = totalOrders > 0 ? totalRevenue / totalOrders : 0;

    const paidRevenue = validOrders
      .filter((o) => o.paymentStatus === "paid" || o.orderStatus === "completed")
      .reduce((sum, o) => sum + (o.total ?? 0), 0);

    const pendingRevenue = totalRevenue - paidRevenue;
    const cancelledRevenue = cancelledOrders.reduce((sum, o) => sum + (o.total ?? 0), 0);
    const completedCount = validOrders.filter((o) => o.orderStatus === "completed").length;
    const pendingCount = validOrders.filter(
      (o) => o.orderStatus === "pending" || o.orderStatus === "processing"
    ).length;
    const shippingTotal = validOrders.reduce((sum, o) => sum + (o.shippingFee ?? 0), 0);

    // ── Customer approximation ─────────────────────────────────────────────
    const periodIdentifiers = new Set<string>();
    for (const o of validOrders) {
      const phone = (o.customer as { phone?: string })?.phone;
      const email = (o.customer as { email?: string })?.email;
      if (phone) periodIdentifiers.add(`ph:${phone}`);
      if (email) periodIdentifiers.add(`em:${email}`);
    }

    const allOrders = await Order.find({}).select("customer createdAt").lean();
    const allIdentifiers = new Set<string>();
    const preStartIdentifiers = new Set<string>();
    for (const o of allOrders) {
      const phone = (o.customer as { phone?: string })?.phone;
      const email = (o.customer as { email?: string })?.email;
      const createdAt = (o as { createdAt?: Date }).createdAt;
      const isBeforePeriod = createdAt && createdAt < start;
      if (phone) {
        allIdentifiers.add(`ph:${phone}`);
        if (isBeforePeriod) preStartIdentifiers.add(`ph:${phone}`);
      }
      if (email) {
        allIdentifiers.add(`em:${email}`);
        if (isBeforePeriod) preStartIdentifiers.add(`em:${email}`);
      }
    }

    const totalCustomers = allIdentifiers.size;
    let newCustomers = 0;
    for (const id of periodIdentifiers) {
      if (!preStartIdentifiers.has(id)) newCustomers++;
    }

    const totalProducts = await Product.countDocuments();

    // ── Meta Marketing Ad Telemetry (Spend & Blended ROAS) ─────────────────
    let totalAdSpend = 0;
    let totalAdClicks = 0;
    let totalAdImpressions = 0;
    let adCurrency = "BDT";

    try {
      const startStr = toUTCDateString(start);
      const adReports = await MetaAdReport.find({
        tenantId,
        level: "campaign",
        date: { $gte: startStr },
      })
        .select("spend impressions clicks currency")
        .lean();

      for (const r of adReports) {
        totalAdSpend += r.spend || 0;
        totalAdClicks += r.clicks || 0;
        totalAdImpressions += r.impressions || 0;
        if (r.currency) adCurrency = r.currency;
      }
    } catch {
      // Non-fatal if ad report collection empty
    }

    const USD_TO_BDT_RATE = 120;
    const spendInBdt = adCurrency === "USD" ? totalAdSpend * USD_TO_BDT_RATE : totalAdSpend;
    const blendedRoas =
      spendInBdt > 0 ? Math.round((totalRevenue / spendInBdt) * 100) / 100 : 0;

    return NextResponse.json({
      period,
      periodLabel: label,
      generatedAt: new Date().toISOString(),
      revenue: {
        total: Math.round(totalRevenue * 100) / 100,
        paid: Math.round(paidRevenue * 100) / 100,
        pending: Math.round(pendingRevenue * 100) / 100,
        cancelled: Math.round(cancelledRevenue * 100) / 100,
        net: Math.round((totalRevenue - cancelledRevenue) * 100) / 100,
        aov: Math.round(aov * 100) / 100,
        shipping: Math.round(shippingTotal * 100) / 100,
      },
      adSpend: {
        total: Math.round(totalAdSpend * 100) / 100,
        currency: adCurrency,
        currencySymbol: adCurrency === "USD" ? "$" : "৳",
        totalInBdt: Math.round(spendInBdt * 100) / 100,
        exchangeRate: adCurrency === "USD" ? USD_TO_BDT_RATE : 1,
        clicks: totalAdClicks,
        impressions: totalAdImpressions,
        blendedRoas,
      },
      orders: {
        total: totalOrders,
        cancelled: cancelledOrders.length,
        pending: pendingCount,
        completed: completedCount,
      },
      customers: {
        total: totalCustomers,
        new: newCustomers,
      },
      products: {
        total: totalProducts,
      },
    });
  },
  {
    superAdminOnly: true,
    requireMetaSuite: true,
    defaultErrorMessage: "Error computing analytics",
  }
);
