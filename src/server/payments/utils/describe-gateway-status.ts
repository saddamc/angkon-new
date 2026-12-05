/**
 * Turns SSLCOMMERZ settings plus the outcome of the most recent live payment
 * into the status shown on the admin Integrations page. Filled-in keys alone
 * prove nothing: only SSLCOMMERZ accepting a payment session does.
 */

export interface LastLiveGatewayResult {
  /** True when SSLCOMMERZ opened a payment page, false when it refused. */
  ok: boolean;
  /** ISO time of that attempt. */
  at: string;
  /** SSLCOMMERZ's refusal message, when it refused. */
  reason?: string;
}

export interface GatewayStatusInput {
  configured: boolean;
  live: boolean;
  liveReady: boolean;
  lastLive: LastLiveGatewayResult | null;
}

export type GatewayState = "live" | "sandbox" | "not-configured" | "error";

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Dhaka" });

export function describeSslcommerzStatus(input: GatewayStatusInput): { state: GatewayState; detail: string } {
  if (!input.configured) return { state: "not-configured", detail: "Store ID / password missing" };
  if (!input.live) return { state: "sandbox", detail: "Sandbox credentials active" };
  if (!input.liveReady) return { state: "error", detail: "Live mode selected, but the saved store ID is a test store" };
  if (!input.lastLive) return { state: "live", detail: "Live keys saved; no live payment tried yet" };
  if (input.lastLive.ok) return { state: "live", detail: `Working: last live payment started ${shortDate(input.lastLive.at)}` };
  return {
    state: "error",
    detail: `SSLCOMMERZ refused the last live payment (${shortDate(input.lastLive.at)}): ${
      input.lastLive.reason || "no reason given"
    }`,
  };
}
