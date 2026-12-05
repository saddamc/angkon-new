import { callMetaGraphApi, MetaGraphApiError } from "@/server/meta/graph/client";
import { verifyCatalogApiAccess } from "@/server/meta/catalog/verification";
import type { CatalogApiVerificationResult } from "@/server/meta/catalog/types";

/**
 * Live checks behind the Settings "Test Dataset Health" and "Test & Verify
 * Catalog Access" buttons. Each one asks Meta's Graph API about the saved ID
 * with the saved token(s) and reports what Meta answered: no fixed "Verified",
 * no added latency, no fallback IDs.
 */

export type ConnectionTestResult =
  | {
      ok: true;
      status: "Verified" | "No events yet";
      latencyMs: number;
      message: string;
      details: Record<string, unknown>;
    }
  | { ok: false; httpStatus: number; error: string };

/** Tokens to try, in order, without blanks or repeats. */
export function orderedTokens(...tokens: Array<string | undefined | null>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tokens) {
    const token = typeof raw === "string" ? raw.trim() : "";
    if (token && !seen.has(token)) {
      seen.add(token);
      out.push(token);
    }
  }
  return out;
}

const META_ID_PATTERN = /^\d{6,25}$/;

function explainGraphError(error: unknown, what: string): string {
  if (error instanceof MetaGraphApiError) {
    const trace = error.fbtraceId ? ` (fbtrace_id ${error.fbtraceId})` : "";
    switch (error.category) {
      case "INVALID_TOKEN":
        return `Meta rejected the access token: it is invalid or expired${trace}.`;
      case "MISSING_PERMISSIONS":
        return `The access token has no permission to read this ${what}${trace}.`;
      case "RESOURCE_NOT_FOUND":
        return `Meta could not find this ${what} with the saved token. Check the ID, and that the token's system user is assigned to it${trace}.`;
      case "RATE_LIMITED":
        return `Meta is rate limiting requests. Try again in a few minutes${trace}.`;
      default:
        return `${error.message}${trace}`;
    }
  }
  return error instanceof Error ? error.message : "Network error contacting Meta Graph API.";
}

interface DatasetGraphNode {
  id?: string;
  name?: string;
  last_fired_time?: string;
  is_unavailable?: boolean;
}

/**
 * Reads the dataset (pixel) node from Meta. Tokens are tried in order; the
 * first one Meta accepts decides the result.
 */
export async function testDatasetConnection(options: {
  datasetId: string;
  tokens: string[];
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}): Promise<ConnectionTestResult> {
  const datasetId = options.datasetId.trim();
  if (!datasetId) {
    return { ok: false, httpStatus: 400, error: "No Dataset ID is saved. Enter the Dataset ID first." };
  }
  if (!META_ID_PATTERN.test(datasetId)) {
    return { ok: false, httpStatus: 400, error: "Invalid Dataset ID: it must contain digits only." };
  }
  if (options.tokens.length === 0) {
    return {
      ok: false,
      httpStatus: 400,
      error: "No access token is saved. Save a Conversions API or Marketing API token first.",
    };
  }

  let lastError: unknown;
  for (const accessToken of options.tokens) {
    const start = Date.now();
    try {
      const res = await callMetaGraphApi<DatasetGraphNode>(encodeURIComponent(datasetId), {
        accessToken,
        params: { fields: "id,name,last_fired_time,is_unavailable" },
        maxRetries: 0,
        timeoutMs: options.timeoutMs ?? 10_000,
        fetchFn: options.fetchFn,
      });
      const latencyMs = Date.now() - start;
      const node = res.data || {};

      if (node.is_unavailable) {
        return {
          ok: false,
          httpStatus: 400,
          error: `Meta reports dataset ${datasetId} as unavailable. Check it in Events Manager.`,
        };
      }

      const name = node.name ? ` (${node.name})` : "";
      const lastFired = typeof node.last_fired_time === "string" ? node.last_fired_time : null;
      return {
        ok: true,
        status: lastFired ? "Verified" : "No events yet",
        latencyMs,
        message: lastFired
          ? `Meta found dataset ${datasetId}${name}. Last event received by Meta: ${lastFired}.`
          : `Meta found dataset ${datasetId}${name}, but it has not received any events yet.`,
        details: { datasetId: node.id || datasetId, name: node.name || null, lastFiredTime: lastFired },
      };
    } catch (error) {
      lastError = error;
      // Only another token can fix a token or permission problem; anything else is final.
      const retryable =
        error instanceof MetaGraphApiError &&
        (error.category === "INVALID_TOKEN" ||
          error.category === "MISSING_PERMISSIONS" ||
          error.category === "RESOURCE_NOT_FOUND");
      if (!retryable) break;
    }
  }

  return { ok: false, httpStatus: 400, error: explainGraphError(lastError, "dataset") };
}

/**
 * Reads the catalog node from Meta with the catalog token, then the
 * Marketing API token. Compares Meta's product count with the store's.
 */
export async function testCatalogConnection(options: {
  catalogId: string;
  tokens: string[];
  localProductCount: number | null;
  verify?: (catalogId: string, token: string) => Promise<CatalogApiVerificationResult>;
}): Promise<ConnectionTestResult> {
  const catalogId = options.catalogId.trim();
  const verify = options.verify ?? verifyCatalogApiAccess;
  if (!catalogId) {
    return { ok: false, httpStatus: 400, error: "No Catalog ID is saved. Enter the Catalog ID first." };
  }
  if (!META_ID_PATTERN.test(catalogId)) {
    return { ok: false, httpStatus: 400, error: "Invalid Catalog ID: it must contain digits only." };
  }
  if (options.tokens.length === 0) {
    return {
      ok: false,
      httpStatus: 400,
      error: "No access token is saved. Save a catalog API token or a Marketing API token first.",
    };
  }

  let last: CatalogApiVerificationResult | null = null;
  for (const token of options.tokens) {
    const start = Date.now();
    const result = await verify(catalogId, token);
    if (result.ok) {
      const latencyMs = Date.now() - start;
      const name = result.catalogName ? ` (${result.catalogName})` : "";
      const metaCount = typeof result.productCount === "number" ? result.productCount : null;
      const local = options.localProductCount;
      const counts =
        metaCount === null
          ? "Meta did not return a product count."
          : local === null
            ? `Meta holds ${metaCount} products.`
            : metaCount === local
              ? `Meta holds ${metaCount} products, the same as the store feed.`
              : `Meta holds ${metaCount} products; the store feed has ${local}.`;
      return {
        ok: true,
        status: "Verified",
        latencyMs,
        message: `Meta found catalog ${result.catalogId}${name}. ${counts}`,
        details: {
          catalogId: result.catalogId,
          catalogName: result.catalogName || null,
          metaProductCount: metaCount,
          storeProductCount: local,
        },
      };
    }
    last = result;
  }

  const trace = last?.fbtraceId ? ` (fbtrace_id ${last.fbtraceId})` : "";
  return {
    ok: false,
    httpStatus: 400,
    error: `${last?.error || "Meta rejected the catalog request."}${trace}`,
  };
}
