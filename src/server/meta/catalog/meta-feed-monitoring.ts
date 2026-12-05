import { connectToDatabase } from "@/server/db/mongodb";
import {
  type MetaImportStatus,
  type IMetaImportStats,
} from "@/models/MetaCatalogConfig";
import { callMetaGraphApi, MetaGraphApiError } from "@/server/meta/graph/client";
import { getOrInitCatalogConfig } from "./meta-catalog-connection";
import { getMetaCatalogSettings } from "./meta-catalog";
import { getMetaMarketingSettings } from "../marketing/meta-marketing-settings";
import { getPixelSettings } from "../pixel/pixel-settings";
import { DEFAULT_TENANT_ID } from "@/server/auth/tenant";
import { resolveEnvMetaToken } from "@/server/env/config";

/**
 * A ProductFeedUpload node as Meta documents it. There is no status field:
 * an upload is still running until it has an end_time.
 */
export interface MetaUploadBatchSession {
  id: string;
  start_time?: string;
  end_time?: string;
  input_method?: string;
  num_detected_items?: number;
  num_persisted_items?: number;
  num_invalid_items?: number;
  num_deleted_items?: number;
  error_count?: number;
  warning_count?: number;
}

/** A ProductFeedUploadError, read from the upload's `errors` edge. */
export interface MetaUploadError {
  summary?: string;
  description?: string;
  severity?: string;
}

export const FEED_UPLOAD_FIELDS =
  "id,start_time,end_time,input_method,num_detected_items,num_persisted_items,num_invalid_items,num_deleted_items,error_count,warning_count";

/** Maps one upload to our import status and counts. */
export function summarizeFeedUpload(upload: MetaUploadBatchSession): {
  status: MetaImportStatus;
  stats: IMetaImportStats;
} {
  const detected = upload.num_detected_items || 0;
  const persisted = upload.num_persisted_items || 0;
  const invalid = upload.num_invalid_items || 0;
  const errorCount = upload.error_count || 0;
  const stats: IMetaImportStats = {
    productsProcessed: detected,
    productsAccepted: Math.max(detected - invalid, 0),
    productsRejected: invalid,
    errorCount,
  };

  if (upload.start_time && !upload.end_time) return { status: "RUNNING", stats };
  if (!upload.end_time) return { status: "NOT_STARTED", stats };
  if (invalid > 0 && detected - invalid > 0) return { status: "PARTIAL", stats };
  if (detected > 0 && invalid >= detected) return { status: "FAILED", stats };
  if (detected === 0 && persisted === 0 && errorCount > 0) return { status: "FAILED", stats };
  return { status: "SUCCESS", stats };
}

export interface FeedImportStatusResult {
  ok: boolean;
  productFeedId: string;
  importStatus: MetaImportStatus;
  metaSessionStatus?: string;
  startTime?: string;
  endTime?: string;
  stats: IMetaImportStats;
  lastSuccessfulImportAt?: string | null;
  error?: string;
  errorSamples?: Array<{ message: string; severity?: string }>;
  checkedAt: string;
}

/**
 * Retrieves the latest feed upload session metrics from Meta Commerce Manager.
 */
export async function checkFeedImportStatus(options: {
  tenantId?: string;
  fetchFn?: typeof fetch;
}): Promise<FeedImportStatusResult> {
  const tenantId = options.tenantId?.trim() || DEFAULT_TENANT_ID;
  const checkedAt = new Date().toISOString();
  try {
    await connectToDatabase();
  } catch {
    // In-memory fallback
  }

  const config = await getOrInitCatalogConfig(tenantId);
  const feedId = config.productFeedId?.trim();
  let token = config.getDecryptedToken();

  if (!token) {
    const [catalogSettings, marketingSettings, pixelSettings] = await Promise.all([
      getMetaCatalogSettings(tenantId).catch(() => null),
      getMetaMarketingSettings(tenantId).catch(() => null),
      getPixelSettings(tenantId).catch(() => null),
    ]);
    token =
      catalogSettings?.catalogApiToken?.trim() ||
      marketingSettings?.accessToken?.trim() ||
      pixelSettings?.capiAccessToken?.trim() ||
      resolveEnvMetaToken();
  }

  if (!feedId) {
    return {
      ok: false,
      productFeedId: "",
      importStatus: "NOT_STARTED",
      stats: { productsProcessed: 0, productsAccepted: 0, productsRejected: 0, errorCount: 0 },
      error: "No registered product feed found. Please register the feed first.",
      checkedAt,
    };
  }

  if (!token) {
    return {
      ok: false,
      productFeedId: feedId,
      importStatus: "FAILED",
      stats: { productsProcessed: 0, productsAccepted: 0, productsRejected: 0, errorCount: 0 },
      error: "Meta access token is missing.",
      checkedAt,
    };
  }

  try {
    const uploadsResponse = await callMetaGraphApi<{
      data: MetaUploadBatchSession[];
    }>(`${feedId}/uploads`, {
      accessToken: token,
      fetchFn: options.fetchFn,
      params: { fields: FEED_UPLOAD_FIELDS, limit: 1 },
      timeoutMs: 12_000,
    });

    const uploads = uploadsResponse.data.data || [];
    if (uploads.length === 0) {
      config.lastImportStatus = "NOT_STARTED";
      config.lastImportError = null;
      await config.save();

      return {
        ok: true,
        productFeedId: feedId,
        importStatus: "NOT_STARTED",
        stats: { productsProcessed: 0, productsAccepted: 0, productsRejected: 0, errorCount: 0 },
        checkedAt,
      };
    }

    const latest = uploads[0];
    const { status: computedStatus, stats } = summarizeFeedUpload(latest);
    const accepted = stats.productsAccepted;
    const metaStatus = latest.end_time ? "COMPLETED" : "IN_PROGRESS";

    // Error details live on the upload's `errors` edge, not on the upload itself.
    let uploadErrors: MetaUploadError[] = [];
    if ((stats.errorCount > 0 || stats.productsRejected > 0) && latest.id) {
      try {
        const errorsResponse = await callMetaGraphApi<{ data: MetaUploadError[] }>(
          `${latest.id}/errors`,
          {
            accessToken: token,
            fetchFn: options.fetchFn,
            params: { fields: "summary,description,severity", limit: 5 },
            timeoutMs: 12_000,
            maxRetries: 0,
          }
        );
        uploadErrors = errorsResponse.data.data || [];
      } catch {
        uploadErrors = [];
      }
    }

    config.lastImportStatus = computedStatus;
    config.lastImportStats = stats;

    if (accepted > 0 && latest.end_time) {
      config.lastSuccessfulImportAt = new Date(latest.end_time);
    } else if (accepted > 0 && !config.lastSuccessfulImportAt) {
      config.lastSuccessfulImportAt = new Date();
    }

    const errorSamples = uploadErrors.slice(0, 5).map((e) => ({
      message: e.summary || e.description || "Import warning or error",
      severity: e.severity,
    }));

    if (errorSamples.length > 0) {
      config.lastImportError = errorSamples[0].message;
    } else if (computedStatus === "FAILED") {
      config.lastImportError = `Meta could not import the feed (${stats.productsRejected} invalid of ${stats.productsProcessed} items).`;
    } else {
      config.lastImportError = null;
    }

    await config.save();

    return {
      ok: true,
      productFeedId: feedId,
      importStatus: computedStatus,
      metaSessionStatus: metaStatus,
      startTime: latest.start_time,
      endTime: latest.end_time,
      stats,
      lastSuccessfulImportAt: config.lastSuccessfulImportAt
        ? config.lastSuccessfulImportAt.toISOString()
        : null,
      error: config.lastImportError || undefined,
      errorSamples: errorSamples.length > 0 ? errorSamples : undefined,
      checkedAt,
    };
  } catch (err) {
    const errorMsg =
      err instanceof MetaGraphApiError
        ? err.message
        : err instanceof Error
        ? err.message
        : "Failed to query Meta feed upload status.";

    return {
      ok: false,
      productFeedId: feedId,
      importStatus: config.lastImportStatus || "FAILED",
      stats: config.lastImportStats || {
        productsProcessed: 0,
        productsAccepted: 0,
        productsRejected: 0,
        errorCount: 0,
      },
      error: errorMsg,
      checkedAt,
    };
  }
}
