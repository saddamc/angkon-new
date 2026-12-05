/**
 * Client-safe display helpers for the admin Catalog page. No secrets are
 * created here: the feed key arrives from the admin API and is only masked.
 */

/** Hides most of the `feed_key` query value so the URL can be shown on screen. */
export function maskFeedKey(url: string): string {
  return url.replace(/([?&](?:feed_key|key)=)([^&#]+)/gi, (_match, prefix: string, value: string) =>
    value.length <= 6 ? `${prefix}••••` : `${prefix}${value.slice(0, 6)}••••`
  );
}

const BANGLADESH_OFFSET_HOURS = 6;

function clock(hour24: number, minute: number): string {
  const h = ((hour24 % 24) + 24) % 24;
  const suffix = h < 12 ? "AM" : "PM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${suffix}`;
}

/**
 * "Daily at 04:00 UTC (10:00 AM Bangladesh time)". The feed schedule is stored
 * in UTC; Bangladesh is UTC+6 all year.
 */
export function describeFeedSchedule(schedule?: {
  interval?: string;
  hour?: number;
  minute?: number;
}): string {
  const hour = typeof schedule?.hour === "number" ? schedule.hour : 4;
  const minute = typeof schedule?.minute === "number" ? schedule.minute : 0;
  const interval = (schedule?.interval || "DAILY").toUpperCase();
  const utc = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")} UTC`;
  const local = `${clock(hour + BANGLADESH_OFFSET_HOURS, minute)} Bangladesh time`;
  if (interval === "HOURLY") return "Every hour";
  const prefix = interval === "WEEKLY" ? "Weekly at" : "Daily at";
  return `${prefix} ${utc} (${local})`;
}

/** Bangladesh clock time of the scheduled fetch, e.g. "10:00 AM". */
export function feedScheduleLocalTime(schedule?: { hour?: number; minute?: number }): string {
  const hour = typeof schedule?.hour === "number" ? schedule.hour : 4;
  const minute = typeof schedule?.minute === "number" ? schedule.minute : 0;
  return clock(hour + BANGLADESH_OFFSET_HOURS, minute);
}

/** Plain words for the stored Meta feed import status. */
export function describeImportStatus(status?: string | null): string {
  switch ((status || "").toUpperCase()) {
    case "SUCCESS":
      return "Imported";
    case "PARTIAL":
      return "Imported with issues";
    case "RUNNING":
      return "Importing now";
    case "FAILED":
      return "Import failed";
    default:
      return "Not fetched yet";
  }
}
