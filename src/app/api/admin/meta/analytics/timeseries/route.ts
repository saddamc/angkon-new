import { NextRequest, NextResponse } from "next/server";
import Order from "@/models/Order";
import { MetaAdReport } from "@/models/MetaAdReport";
import { MetaEventLog } from "@/models/MetaEventLog";
import { withAdminRoute } from "@/server/http";
import {
  getAnalyticsPeriodRange,
  isInvalidAnalyticsOrderStatus,
  toUTCDateString,
} from "@/server/meta/analytics-period";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface TimeseriesBucket {
  revenue: number;
  orders: number;
  spend: number;
  clicks: number;
  impressions: number;
  events: number;
  websiteEvents: number;
  serverEvents: number;
}

function emptyBucket(): TimeseriesBucket {
  return {
    revenue: 0,
    orders: 0,
    spend: 0,
    clicks: 0,
    impressions: 0,
    events: 0,
    websiteEvents: 0,
    serverEvents: 0,
  };
}

export const GET = withAdminRoute(
  async (request: NextRequest, { tenantId }) => {
    const searchParams = request.nextUrl.searchParams;
    const periodParam = searchParams.get("period");
    const rawDays = parseInt(searchParams.get("days") ?? "30", 10);

    const now = new Date();
    let days = 30;
    let start: Date;
    const periodName = periodParam || "30d";
    const isToday = periodParam === "today";

    if (isToday) {
      days = 1;
      start = new Date(now.getTime() - 24 * 3600000);
    } else if (periodParam === "7d") {
      days = 7;
      start = getAnalyticsPeriodRange("7d", now).start;
    } else if (periodParam === "month") {
      start = getAnalyticsPeriodRange("month", now).start;
      days = Math.max(Math.ceil(Math.abs(now.getTime() - start.getTime()) / 86400000), 1);
    } else if (periodParam === "year") {
      start = getAnalyticsPeriodRange("year", now).start;
      days = Math.min(Math.max(Math.ceil(Math.abs(now.getTime() - start.getTime()) / 86400000), 1), 365);
    } else {
      days = isNaN(rawDays) || rawDays < 1 ? 30 : Math.min(rawDays, 90);
      start = new Date(now);
      start.setUTCDate(start.getUTCDate() - days);
      start.setUTCHours(0, 0, 0, 0);
    }

    const orders = await Order.find({
      createdAt: { $gte: start },
    })
      .select("total orderStatus createdAt")
      .lean();

    const byKey = new Map<string, TimeseriesBucket>();

    for (const o of orders) {
      if (isInvalidAnalyticsOrderStatus(o.orderStatus)) continue;
      const createdAt = (o as { createdAt?: Date }).createdAt;
      if (!createdAt) continue;

      const keyStr = isToday
        ? `${createdAt.toISOString().slice(0, 13)}:00`
        : toUTCDateString(createdAt);

      const existing = byKey.get(keyStr) ?? emptyBucket();
      existing.revenue += o.total ?? 0;
      existing.orders += 1;
      byKey.set(keyStr, existing);
    }

    let adCurrency = "BDT";
    try {
      const startStr = toUTCDateString(start);
      const adReports = await MetaAdReport.find({
        tenantId,
        level: "campaign",
        date: { $gte: startStr },
      })
        .select("date spend impressions clicks currency")
        .lean();

      for (const r of adReports) {
        if (!r.date) continue;
        if (r.currency) adCurrency = r.currency;
        const existing = byKey.get(r.date) ?? emptyBucket();
        existing.spend += r.spend || 0;
        existing.clicks += r.clicks || 0;
        existing.impressions += r.impressions || 0;
        byKey.set(r.date, existing);
      }
    } catch {
      // Ignore if reports not available
    }

    try {
      const groupFormat = isToday ? "%Y-%m-%d %H:00" : "%Y-%m-%d";
      const eventAgg = await MetaEventLog.aggregate([
        {
          $match: {
            tenantId,
            createdAt: { $gte: start },
          },
        },
        {
          $group: {
            _id: { $dateToString: { format: groupFormat, date: "$createdAt" } },
            total: { $sum: 1 },
            website: { $sum: { $cond: [{ $eq: ["$source", "browser"] }, 1, 0] } },
            server: { $sum: { $cond: [{ $ne: ["$source", "browser"] }, 1, 0] } },
          },
        },
      ]);

      for (const item of eventAgg) {
        if (!item._id) continue;
        const existing = byKey.get(item._id) ?? emptyBucket();
        existing.events += item.total || 0;
        existing.websiteEvents += item.website || 0;
        existing.serverEvents += item.server || 0;
        byKey.set(item._id, existing);
      }
    } catch (err) {
      console.warn("[Meta Timeseries] Event aggregation error:", err);
    }

    interface TimeseriesPoint extends TimeseriesBucket {
      date: string;
      timeLabel: string;
      formattedDateTime: string;
    }

    const series: TimeseriesPoint[] = [];

    if (isToday) {
      const currentHour = new Date(now);
      currentHour.setMinutes(0, 0, 0);

      for (let i = 23; i >= 0; i--) {
        const bucketTime = new Date(currentHour.getTime() - i * 3600000);
        const isoKey = `${bucketTime.toISOString().slice(0, 13)}:00`;
        const entry = byKey.get(isoKey) ?? emptyBucket();

        const hours = bucketTime.getUTCHours();
        const ampm = hours >= 12 ? "PM" : "AM";
        const h12 = hours % 12 === 0 ? 12 : hours % 12;
        const timeLabel = `${h12}:00 ${ampm}`;
        const formattedDateTime = `${bucketTime.getUTCMonth() + 1}/${bucketTime.getUTCDate()}/${String(bucketTime.getUTCFullYear()).slice(2)}, ${timeLabel}`;

        series.push({
          date: isoKey,
          timeLabel,
          formattedDateTime,
          revenue: Math.round(entry.revenue * 100) / 100,
          orders: entry.orders,
          spend: Math.round(entry.spend * 100) / 100,
          clicks: entry.clicks,
          impressions: entry.impressions,
          events: entry.events,
          websiteEvents: entry.websiteEvents,
          serverEvents: entry.serverEvents,
        });
      }
    } else {
      const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      for (let i = days - 1; i >= 0; i--) {
        const d = new Date(now);
        d.setUTCDate(d.getUTCDate() - i);
        d.setUTCHours(0, 0, 0, 0);
        const dateStr = toUTCDateString(d);
        const entry = byKey.get(dateStr) ?? emptyBucket();

        const formattedDateTime = `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${String(d.getUTCFullYear()).slice(2)}`;
        const timeLabel = `${monthNames[d.getUTCMonth()]} ${d.getUTCDate()}`;

        series.push({
          date: dateStr,
          timeLabel,
          formattedDateTime,
          revenue: Math.round(entry.revenue * 100) / 100,
          orders: entry.orders,
          spend: Math.round(entry.spend * 100) / 100,
          clicks: entry.clicks,
          impressions: entry.impressions,
          events: entry.events,
          websiteEvents: entry.websiteEvents,
          serverEvents: entry.serverEvents,
        });
      }
    }

    return NextResponse.json({
      days,
      period: periodName,
      currency: adCurrency,
      currencySymbol: adCurrency === "USD" ? "$" : "৳",
      series,
    });
  },
  {
    superAdminOnly: true,
    requireMetaSuite: true,
    defaultErrorMessage: "Error computing timeseries",
  }
);
