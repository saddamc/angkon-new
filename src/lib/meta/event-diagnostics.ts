/**
 * Events Manager diagnostics built only from data the page has loaded: the
 * delivery queue, browser/server pairing, Meta's match-quality scores and the
 * saved settings. Nothing here is a fixed message; an empty list means no
 * problem was found.
 */

/** "info" is a note about something already over; it needs no action and is not counted as a problem. */
export type DiagnosticSeverity = "error" | "warning" | "info";

export interface EventDiagnostic {
  id: string;
  severity: DiagnosticSeverity;
  title: string;
  detail: string;
  action: string;
}

export interface EventDiagnosticsInput {
  pixelId: string;
  hasCapiToken: boolean;
  /** Settings finished loading; before that nothing is reported. */
  settingsLoaded: boolean;
  delivery: { queued: number; retrying: number; failed: number; lastFailedAt?: string | null } | null;
  dedup: { pairedCount: number; browserOnlyCount: number; serverOnlyCount: number } | null;
  emqStatus: string;
  emq: Array<{ eventName: string; score: number | null }>;
  metaVolumesStatus: string;
  /** Current time in ms; passed in so the result does not depend on the clock. */
  now?: number;
}

/** A queue longer than this is reported as a backlog. */
export const QUEUE_BACKLOG_THRESHOLD = 50;
/** Meta labels match quality below 6.0 as poor. */
export const LOW_MATCH_QUALITY = 6;
/** Meta rejects server events whose event_time is older than this. */
export const META_MAX_EVENT_AGE_DAYS = 7;
/** Share of events sent by only one channel that is still normal. */
export const UNPAIRED_SHARE_LIMIT = 0.05;

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

export function buildEventDiagnostics(input: EventDiagnosticsInput): EventDiagnostic[] {
  const out: EventDiagnostic[] = [];
  if (!input.settingsLoaded) return out;

  if (!input.pixelId.trim()) {
    out.push({
      id: "no-dataset",
      severity: "error",
      title: "No Dataset ID is saved",
      detail: "Without a Dataset ID, no events can be sent to Meta.",
      action: "Add the Dataset ID in Meta Suite Settings → Dataset & Pixel.",
    });
  }

  if (!input.hasCapiToken) {
    out.push({
      id: "no-capi-token",
      severity: "error",
      title: "Server events are off",
      detail: "No Conversions API token is saved, so only the browser pixel sends events. Ad blockers and iOS privacy settings stop many of those.",
      action: "Save a Conversions API token in Meta Suite Settings → Conversions API.",
    });
  }

  const failed = input.delivery?.failed ?? 0;
  const lastFailedMs = input.delivery?.lastFailedAt ? Date.parse(input.delivery.lastFailedAt) : NaN;
  const now = input.now ?? Date.now();
  const failuresAreOld =
    Number.isFinite(lastFailedMs) && now - lastFailedMs > META_MAX_EVENT_AGE_DAYS * 24 * 60 * 60 * 1000;
  if (failed > 0 && failuresAreOld) {
    const day = new Date(lastFailedMs).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
    out.push({
      id: "old-failed-deliveries",
      severity: "info",
      title: `${plural(failed, "server event")} failed earlier; none since ${day}`,
      detail: "These failed more than 7 days ago. Events sent since then are reaching Meta.",
      action: "Nothing. Meta does not accept events older than 7 days, so they can't be resent. They leave this count once they are older than the selected date range.",
    });
  } else if (failed > 0) {
    out.push({
      id: "failed-deliveries",
      severity: "error",
      title: `${plural(failed, "server event")} failed to reach Meta`,
      detail: "Meta rejected these events or they ran out of retries.",
      action: "Use “Retry failed events” below, then check the History tab for the error Meta returned.",
    });
  }

  const waiting = (input.delivery?.queued ?? 0) + (input.delivery?.retrying ?? 0);
  if (waiting > QUEUE_BACKLOG_THRESHOLD) {
    out.push({
      id: "queue-backlog",
      severity: "warning",
      title: `${plural(waiting, "event")} waiting to be sent`,
      detail: "The send queue is building up. Meta may be slow or rate limiting requests.",
      action: "Use “Send queued events now” below. If it keeps growing, check the Meta token.",
    });
  }

  if (input.emqStatus === "ready") {
    const low = input.emq.filter((e) => typeof e.score === "number" && e.score < LOW_MATCH_QUALITY);
    if (low.length > 0) {
      out.push({
        id: "low-match-quality",
        severity: "warning",
        title: `Low match quality: ${low.map((e) => `${e.eventName} ${e.score!.toFixed(1)}`).join(", ")}`,
        detail: "Meta cannot match these events to people well, so ads learn less from them.",
        action: "Collect phone and email at checkout, and keep sending the browser ID (fbp) and click ID (fbc).",
      });
    }
  }

  if (input.dedup) {
    const { pairedCount, browserOnlyCount, serverOnlyCount } = input.dedup;
    const unpaired = browserOnlyCount + serverOnlyCount;
    const total = pairedCount + unpaired;
    if (total > 0 && unpaired / total > UNPAIRED_SHARE_LIMIT) {
      out.push({
        id: "unpaired-events",
        severity: "warning",
        title: `${plural(unpaired, "event")} sent by only one channel`,
        detail: `${browserOnlyCount.toLocaleString()} came only from the browser and ${serverOnlyCount.toLocaleString()} only from the server, so Meta cannot match them as one event.`,
        action: "Check that the browser and server send the same event_id for each action.",
      });
    }
  }

  if (input.metaVolumesStatus === "no-permission") {
    out.push({
      id: "no-insights-permission",
      severity: "warning",
      title: "Meta's own event counts can't be read",
      detail: "The saved token can send events but cannot read Meta's counts, so the table shows only your store's counts.",
      action: "Give the token the read_insights permission in Meta Business Settings → System users.",
    });
  }

  return out;
}

/** Problems that need action: errors and warnings, not notes. */
export function countDiagnosticProblems(list: EventDiagnostic[]): number {
  return list.filter((d) => d.severity !== "info").length;
}
