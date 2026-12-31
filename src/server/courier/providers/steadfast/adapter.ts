import {
  buildRecipientAddress,
  findParcelInputError,
  extractSteadfastPayloadError,
  isMovementMessage,
  mapSteadfastStatus,
  normalizeBdPhone,
  type ShipmentStatus,
} from "./utils";
import { getServerConfig } from "@/server/env/config";
import type {
  BulkShipmentInputItem,
  BulkShipmentResultItem,
  CourierAdapter,
  CreateShipmentInput,
  CreateShipmentResult,
  CourierBalanceResult,
  CourierError,
  ShipmentStatusResult,
} from "../../core/types";

/**
 * Steadfast courier adapter.
 *
 * Credentials are read from server-only environment variables and never leave
 * this module. Responses are parsed tolerantly because Steadfast returns the
 * consignment either at the root or inside `data` / `consignment`.
 */

const DEFAULT_BASE_URL = "https://portal.packzy.com/api/v1";
const TIMEOUT_MS = 8_000;
const RECOVERY_TIMEOUT_MS = 5_000;
/**
 * A booking gets longer, because giving up early leaves a parcel nobody knows
 * about. With the recovery lookups it must stay under the 45 s order lock.
 */
const CREATE_TIMEOUT_MS = 20_000;

type Raw = Record<string, unknown>;

function isObject(value: unknown): value is Raw {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asObjectArray(value: unknown): Raw[] {
  return Array.isArray(value) ? value.filter(isObject) : isObject(value) ? [value] : [];
}

function readString(source: Raw, keys: string[]): string | null {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return null;
}

function readNumber(source: Raw, keys: string[]): number | null {
  for (const key of keys) {
    const value = source[key];
    const parsed = typeof value === "string" ? Number(value) : value;
    if (typeof parsed === "number" && Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function candidates(payload: unknown): Raw[] {
  const root = isObject(payload) ? payload : {};
  return [
    root,
    ...asObjectArray(root.data),
    ...asObjectArray(root.consignment),
    ...asObjectArray(root.order),
    ...asObjectArray(root.result),
  ];
}

export interface SteadfastConfig {
  apiKey: string;
  secretKey: string;
  baseUrl: string;
}

export function getSteadfastConfig(): SteadfastConfig {
  const { steadfast } = getServerConfig({
    ...process.env,
    STEADFAST_API_KEY: process.env.STEADFAST_API_KEY,
    STEADFAST_SECRET_KEY: process.env.STEADFAST_SECRET_KEY,
    STEADFAST_BASE_URL: process.env.STEADFAST_BASE_URL,
  }).courier;
  return {
    apiKey: steadfast.apiKey,
    secretKey: steadfast.secretKey,
    baseUrl: steadfast.baseUrl || DEFAULT_BASE_URL,
  };
}

export function isSteadfastConfigured(): boolean {
  const config = getSteadfastConfig();
  return Boolean(config.apiKey && config.secretKey && config.baseUrl);
}

export interface NormalisedCreatedShipment {
  consignmentId: string | null;
  trackingCode: string | null;
  rawStatus: string | null;
  status: ShipmentStatus;
  deliveryCharge: number | null;
}

export function normaliseSteadfastCreate(payload: unknown): NormalisedCreatedShipment {
  const list = candidates(payload);
  const read = (keys: string[]) => {
    for (const candidate of list) {
      const value = readString(candidate, keys);
      if (value) return value;
    }
    return null;
  };
  const rawStatus = read(["status", "delivery_status", "deliveryStatus"]);
  const consignmentId = read(["consignment_id", "consignmentId", "cid"]);
  const trackingCode = read(["tracking_code", "trackingCode", "tracking_id"]);
  const mappedStatus = mapSteadfastStatus(rawStatus);

  // Steadfast's create_order echoes a numeric HTTP-like `status` (e.g. 200),
  // which the mapper reports as "unknown". A create that returned a
  // consignment id IS a booked consignment — its first real courier status
  // arrives with the first status sync. Never report a fresh booking as
  // "unknown" (that status is reserved for removed/indeterminate parcels).
  const status: ShipmentStatus =
    mappedStatus === "unknown" && (consignmentId || trackingCode)
      ? "booked"
      : mappedStatus;

  return {
    consignmentId,
    trackingCode,
    rawStatus,
    status,
    deliveryCharge: (() => {
      for (const candidate of list) {
        const value = readNumber(candidate, ["delivery_charge", "deliveryCharge"]);
        if (value !== null) return value;
      }
      return null;
    })(),
  };
}

export function normaliseSteadfastStatus(payload: unknown): {
  rawStatus: string | null;
  status: ShipmentStatus;
} {
  const list = candidates(payload);
  const read = (keys: string[]) => {
    for (const candidate of list) {
      const value = readString(candidate, keys);
      if (value) return value;
    }
    return null;
  };
  const rawStatus = read(["delivery_status", "status", "deliveryStatus"]);
  return { rawStatus, status: mapSteadfastStatus(rawStatus) };
}

function readError(payload: unknown): string {
  const extracted = extractSteadfastPayloadError(payload);
  if (extracted?.message) return extracted.message;
  const list = candidates(payload);
  for (const candidate of list) {
    const nested = extractSteadfastPayloadError(candidate);
    if (nested?.message) return nested.message;
    const message =
      readString(candidate, ["message", "error", "detail"]) ||
      readString(candidate, ["failedreason"]);
    if (message) return message;
  }
  return "";
}

function classify(status: number, payload: unknown, fallback: string): CourierError {
  const extracted = extractSteadfastPayloadError(payload);
  const message = extracted?.message || readError(payload) || fallback;
  const effectiveStatus = status === 200 && extracted?.statusCode ? extracted.statusCode : status;
  const lower = message.toLowerCase();
  if (lower.includes("invoice") && /exist|duplicate|already|taken/.test(lower)) {
    return { code: "duplicate", message: "This order already has a consignment at Steadfast." };
  }
  if (effectiveStatus === 401 || effectiveStatus === 403) {
    return { code: "auth", message: "Steadfast rejected the API credentials." };
  }
  if (effectiveStatus === 429) {
    return { code: "rate-limited", message: "Steadfast is rate limiting requests. Try again shortly." };
  }
  if (effectiveStatus === 400 || effectiveStatus === 422) {
    return { code: "validation", message: message || "Steadfast rejected the shipment details." };
  }
  return { code: "upstream", message: message || "Steadfast is unavailable right now." };
}

async function requestOnce(
  path: string,
  init: { method: "GET" | "POST"; body?: unknown; timeoutMs?: number }
): Promise<{ status: number; payload: unknown; error?: CourierError }> {
  const config = getSteadfastConfig();
  if (!isSteadfastConfigured()) {
    return {
      status: 0,
      payload: null,
      error: {
        code: "not-configured",
        message: "Steadfast credentials are not configured on the server.",
      },
    };
  }

  const effectiveTimeout = init.timeoutMs || TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), effectiveTimeout);

  try {
    const response = await fetch(`${config.baseUrl}${path}`, {
      method: init.method,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "Api-Key": config.apiKey,
        "Secret-Key": config.secretKey,
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: controller.signal,
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      return {
        status: response.status,
        payload,
        error: classify(response.status, payload, `Steadfast returned HTTP ${response.status}.`),
      };
    }

    // Steadfast / Packzy occasionally responds with HTTP 200 and `{ status: 400, errors: {...} }`.
    const embeddedError = extractSteadfastPayloadError(payload);
    if (embeddedError && embeddedError.statusCode && embeddedError.statusCode >= 400) {
      return {
        status: embeddedError.statusCode,
        payload,
        error: classify(
          embeddedError.statusCode,
          payload,
          `Steadfast rejected the request (${embeddedError.statusCode}).`
        ),
      };
    }

    return { status: response.status, payload };
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    return {
      status: 0,
      payload: null,
      error: {
        code: aborted ? "timeout" : "upstream",
        message: aborted
          ? "Steadfast did not respond in time."
          : "Could not reach Steadfast.",
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

async function request(
  path: string,
  init: { method: "GET" | "POST"; body?: unknown; timeoutMs?: number }
): Promise<{ status: number; payload: unknown; error?: CourierError }> {
  const first = await requestOnce(path, init);
  if (
    init.method === "GET" &&
    first.error &&
    (first.error.code === "timeout" || first.error.code === "upstream" || first.status >= 500)
  ) {
    return requestOnce(path, init);
  }
  return first;
}

export const steadfastAdapter: CourierAdapter = {
  provider: "steadfast",

  isConfigured: isSteadfastConfigured,

  async createShipment(input: CreateShipmentInput): Promise<CreateShipmentResult> {
    const inputError = findParcelInputError(input);
    if (inputError) return { ok: false, error: { code: "validation", message: inputError } };
    const phone = normalizeBdPhone(input.recipientPhone) as string;
    const address = buildRecipientAddress([input.recipientAddress]);

    // The invoice is not looked up first: Steadfast answers 401 for one it does
    // not know, and ten of those in five minutes lock the account for an hour.
    // It refuses a repeated invoice itself, so a retry cannot book twice.
    const invoice = (input.invoice || input.orderNumber).trim();
    const codAmount = Math.round(input.codAmount);
    const booking = { invoice, codAmount, phone, address };
    const requestBody: Record<string, unknown> = {
      invoice,
      recipient_name: input.recipientName.trim().slice(0, 100),
      recipient_phone: phone,
      recipient_address: address,
      cod_amount: codAmount,
    };

    if (input.note) {
      requestBody.note = input.note.trim().slice(0, 480);
    }

    // Supported documented Steadfast optional fields
    const itemDesc = input.itemDescription || input.providerMeta?.itemDescription;
    if (itemDesc && typeof itemDesc === "string") {
      requestBody.item_description = itemDesc.trim().slice(0, 250);
    }
    const lot = input.totalLot ?? input.providerMeta?.totalLot;
    if (typeof lot === "number" && lot > 0) {
      requestBody.total_lot = Math.round(lot);
    }

    // Explicitly guarantee unsupported fields like weight or parcel_type are NEVER sent
    delete requestBody.weight;
    delete requestBody.parcel_type;

    const result = await request("/create_order", {
      method: "POST",
      body: requestBody,
      timeoutMs: CREATE_TIMEOUT_MS,
    });

    if (result.error) {
      const isDuplicate = result.error.code === "duplicate";
      // No clear answer (timeout, dropped connection, 5xx): it may be booked.
      const isUncertain = result.error.code === "timeout" || result.error.code === "upstream";
      if (isDuplicate || isUncertain) {
        const recovered = await findBookedParcel(booking, isDuplicate);
        if (recovered) return recovered;
      }
      if (isUncertain) {
        return {
          ok: false,
          error: {
            code: result.error.code,
            message: `${result.error.message} The parcel may or may not be booked. Wait a minute, then book again: Steadfast never books the same invoice twice.`,
          },
        };
      }
      return { ok: false, error: result.error };
    }

    const normalised = normaliseSteadfastCreate(result.payload);
    if (!normalised.consignmentId && !normalised.trackingCode) {
      const recovered = await findBookedParcel(booking, false);
      if (recovered) return recovered;
      const extracted = extractSteadfastPayloadError(result.payload);
      return {
        ok: false,
        error: {
          code: extracted ? "validation" : "upstream",
          message:
            extracted?.message || "Steadfast accepted the request but returned no consignment ID.",
        },
      };
    }

    return {
      ok: true,
      consignmentId: normalised.consignmentId,
      trackingCode: normalised.trackingCode,
      status: normalised.status === "pending" ? "created" : normalised.status,
      deliveryCharge: normalised.deliveryCharge,
      raw: normalised as unknown as Record<string, unknown>,
    };
  },

  async getStatus(input: {
    consignmentId?: string | null;
    trackingCode?: string | null;
    invoice?: string | null;
  }): Promise<ShipmentStatusResult> {
    const consignmentId = String(input.consignmentId || "").trim();
    const trackingCode = String(input.trackingCode || "").trim();
    if (!consignmentId && !trackingCode) {
      return {
        ok: false,
        error: { code: "validation", message: "A consignment or tracking code is required." },
      };
    }

    const path = consignmentId
      ? `/status_by_cid/${encodeURIComponent(consignmentId)}`
      : `/status_by_trackingcode/${encodeURIComponent(trackingCode)}`;

    const result = await request(path, { method: "GET" });
    if (result.error) {
      // Note: Steadfast's API responds with HTTP 401 ("Unauthorized Access") when a
      // consignment ID or tracking code is not found or does not belong to the merchant account.
      if (result.status === 401) {
        return {
          ok: false,
          error: {
            code: "validation",
            message: "Consignment or tracking code not found under this Steadfast merchant account.",
          },
        };
      }
      return { ok: false, error: result.error };
    }

    let payload = result.payload;
    let normalised = normaliseSteadfastStatus(payload);

    // "cancelled" is final here (it is not polled again), so first ask how far
    // the return has got. A failed lookup is reported and tried again later.
    if (normalised.status === "cancelled" && consignmentId) {
      const returned = await request(
        `/status_with_return_status_by_cid/${encodeURIComponent(consignmentId)}`,
        { method: "GET" }
      );
      if (returned.error) return { ok: false, error: returned.error };
      payload = returned.payload;
      normalised = normaliseSteadfastStatus(payload);
    }

    // "pending" and "cancelled" do not say whether the courier has the parcel.
    let status = normalised.status;
    const invoice = String(input.invoice || "").trim();
    if (invoice && (status === "pickup_pending" || status === "cancelled")) {
      const history = await getTrackingHistory(invoice);
      if (history.error) return { ok: false, error: history.error };
      const hasMoved = history.entries.some(
        (entry) =>
          (!consignmentId || readString(entry, ["consignment_id"]) === consignmentId) &&
          isMovementMessage(entry.text)
      );
      if (hasMoved) status = status === "cancelled" ? "return_initiated" : "in_transit";
    }

    return {
      ok: true,
      status,
      rawStatus: normalised.rawStatus || undefined,
      raw: isObject(payload) ? payload : undefined,
    };
  },

  async getBalance(): Promise<CourierBalanceResult> {
    const result = await request("/get_balance", { method: "GET" });
    if (result.error) return { ok: false, error: result.error };

    for (const candidate of candidates(result.payload)) {
      const balance = readNumber(candidate, ["current_balance", "balance", "available_balance"]);
      if (balance !== null) {
        return { ok: true, balance, currency: "BDT", isMock: false, simulated: false };
      }
    }
    return {
      ok: false,
      error: { code: "upstream", message: "Steadfast returned no balance value." },
    };
  },
};

/** Every step Steadfast recorded for an invoice. Only for one it knows: others answer 401. */
async function getTrackingHistory(
  invoice: string
): Promise<{ entries: Raw[]; error?: CourierError }> {
  const result = await request(`/trackings_by_invoice/${encodeURIComponent(invoice)}`, {
    method: "GET",
    timeoutMs: RECOVERY_TIMEOUT_MS,
  });
  if (result.error) return { entries: [], error: result.error };
  return { entries: isObject(result.payload) ? asObjectArray(result.payload.tracking) : [] };
}

/** Steadfast replaces some punctuation with spaces, so only these are compared. */
function lettersAndDigits(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
}

/**
 * Finds the parcel of a booking whose answer was lost or refused as a repeat.
 * /status_by_invoice returns no consignment id, so a new parcel is looked up in
 * the "in review" list, and an approved one (`isKnown`) through its history.
 * Returns null when nothing was found.
 */
async function findBookedParcel(
  booking: { invoice: string; codAmount: number; phone: string; address: string },
  isKnown: boolean
): Promise<CreateShipmentResult | null> {
  const { invoice, codAmount } = booking;
  const list = await request("/parcel_states/in_review?per_page=100", {
    method: "GET",
    timeoutMs: RECOVERY_TIMEOUT_MS,
  });
  const parcels = isObject(list.payload) ? asObjectArray(list.payload.data) : [];
  const parcel = parcels.find((item) => readString(item, ["invoice"]) === invoice);

  if (parcel) {
    const found = normaliseSteadfastCreate(parcel);
    const bookedCod = readNumber(parcel, ["cod_amount"]);
    // The order changed since that booking: the rider would collect the old amount.
    if (bookedCod !== null && bookedCod !== codAmount) {
      return {
        ok: false,
        error: {
          code: "duplicate",
          message: `Steadfast already has parcel ${found.consignmentId} for this order with COD ৳${bookedCod}, but the order now needs ৳${codAmount}. Correct the COD in the Steadfast portal, then book again.`,
        },
      };
    }
    // Corrected after that booking: the rider would go to the old phone or address.
    const bookedPhone = normalizeBdPhone(readString(parcel, ["recipient_phone"]));
    const bookedAddress = readString(parcel, ["recipient_address"]);
    const changed =
      bookedPhone && bookedPhone !== booking.phone
        ? `phone ${bookedPhone}`
        : bookedAddress && lettersAndDigits(bookedAddress) !== lettersAndDigits(booking.address)
          ? `address "${bookedAddress}"`
          : null;
    if (changed) {
      return {
        ok: false,
        error: {
          code: "duplicate",
          message: `Steadfast already has parcel ${found.consignmentId} for this order with ${changed}, which is different from the order now. Correct it in the Steadfast portal, then book again.`,
        },
      };
    }
    if (found.consignmentId || found.trackingCode) {
      return { ok: true, ...found, raw: found as unknown as Record<string, unknown> };
    }
  }

  if (!isKnown) return null;
  const { entries } = await getTrackingHistory(invoice);
  const consignmentId = entries.map((entry) => readString(entry, ["consignment_id"])).find(Boolean);
  if (!consignmentId) return null;
  return {
    ok: true,
    consignmentId,
    trackingCode: null,
    status: "booked",
    deliveryCharge: null,
    raw: { consignment_id: consignmentId, invoice, recovered: true },
  };
}

/**
 * Sends up to 500 parcels per request via Steadfast's `/create_order/bulk-order` endpoint.
 */
export async function createBulkSteadfastShipments(
  items: BulkShipmentInputItem[]
): Promise<{ ok: true; results: BulkShipmentResultItem[] } | { ok: false; error: CourierError }> {
  if (!isSteadfastConfigured()) {
    return {
      ok: false,
      error: {
        code: "not-configured",
        message: "Steadfast credentials are not configured on the server.",
      },
    };
  }
  if (!items.length) return { ok: true, results: [] };

  const results: BulkShipmentResultItem[] = [];
  for (let i = 0; i < items.length; i += 500) {
    const chunk = items.slice(i, i + 500);
    const payloadBody = chunk.map((item) => ({
      invoice: item.invoice,
      recipient_name: item.recipientName.trim().slice(0, 100),
      recipient_phone: normalizeBdPhone(item.recipientPhone) || item.recipientPhone,
      recipient_address: buildRecipientAddress([item.recipientAddress]),
      cod_amount: Math.max(0, Math.round(Number(item.codAmount) || 0)),
      ...(item.note ? { note: item.note.trim().slice(0, 200) } : {}),
    }));

    const res = await request("/create_order/bulk-order", {
      method: "POST",
      body: { data: JSON.stringify(payloadBody) },
    });

    if (res.error) {
      return { ok: false, error: res.error };
    }

    const root = isObject(res.payload) ? res.payload : {};
    const rows = asObjectArray(root.data ?? res.payload);
    for (const row of rows) {
      const invoice = readString(row, ["invoice"]) || "";
      const norm = normaliseSteadfastCreate(row);
      if (norm.consignmentId || norm.trackingCode) {
        results.push({
          invoice,
          ok: true,
          consignmentId: norm.consignmentId,
          trackingCode: norm.trackingCode,
          status: norm.status === "pending" ? "created" : norm.status,
        });
      } else {
        results.push({
          invoice,
          ok: false,
          consignmentId: null,
          trackingCode: null,
          error: readString(row, ["error", "message"]) || "Rejected by Steadfast bulk API",
        });
      }
    }
  }

  return { ok: true, results };
}
