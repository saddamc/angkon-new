import {
  resolveAppEnvironment,
  type AppEnvironment,
} from "./app-environment";

type RawEnv = NodeJS.ProcessEnv | Record<string, string | undefined>;

export const DEV_JWT_FALLBACK = "angkon_local_dev_only_jwt_secret_change_me";
export const DEV_ENCRYPTION_FALLBACK = "angkon_local_dev_only_encryption_key_change_me";
export const DEFAULT_STOREFRONT_SITE_URL = "https://www.angkon.net";
export const DEFAULT_APEX_SITE_URL = "https://angkon.net";
export const DEFAULT_EMAIL_FROM = "ANGKON Orders <orders@angkon.net>";

export const DEFAULT_STEADFAST_BASE_URL = "https://portal.packzy.com/api/v1";
export const DEFAULT_PATHAO_BASE_URL = "https://api-hermes.pathao.com";
export const DEFAULT_REDX_BASE_URL = "https://openapi.redx.com.bd/v1.0.0-beta";
export const DEFAULT_ECOURIER_BASE_URL = "https://backoffice.ecourier.com.bd/api";

export const MONGO_POOL_DEFAULTS = {
  maxPoolSize: 5,
  minPoolSize: 0,
  maxConnecting: 2,
  maxIdleTimeMS: 30000,
  waitQueueTimeoutMS: 5000,
  serverSelectionTimeoutMS: 10000,
  connectTimeoutMS: 10000,
} as const;

function trimmed(value: string | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeUrl(value: string | undefined): string {
  const clean = trimmed(value);
  return clean ? clean.replace(/\/+$/, "") : "";
}

function parseBool(value: string | undefined, defaultValue: boolean): boolean {
  const normalized = trimmed(value).toLowerCase();
  if (normalized === "true") return true;
  if (normalized === "false") return false;
  return defaultValue;
}

export function parseBoundedInt(
  value: string | undefined,
  defaultValue: number,
  min: number,
  max: number
): number {
  const clean = trimmed(value);
  if (!clean) return defaultValue;
  const parsed = Number(clean);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < min || parsed > max) {
    return defaultValue;
  }
  return parsed;
}

export function parseBoundedFloat(
  value: string | undefined,
  defaultValue: number,
  min: number,
  max: number
): number {
  const clean = trimmed(value);
  if (!clean) return defaultValue;
  const parsed = Number(clean);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    return defaultValue;
  }
  return parsed;
}

export interface ServerConfig {
  /** Which deployment is serving: set by the platform, shown in /api/health. */
  deployment: DeploymentInfo;
  env: {
    appEnv: AppEnvironment;
    nodeEnv: string;
    isProduction: boolean;
    nodeEnvIsProduction: boolean;
    port: number;
    primaryTenantId: string;
    tenantId: string;
    disableInProcessWorkers: boolean;
    isVercel: boolean;
    vercelEnv: string;
    vercelRegion: string;
    nextRuntime: string;
    isTestRunner: boolean;
  };
  urls: {
    siteUrl: string;
    apexSiteUrl: string;
    callbackBaseUrl: string;
    explicitCallbackBaseUrl: string;
    ipnBaseUrl: string;
    emailSiteUrl: string;
    metaCatalogBaseUrl: string;
  };
  mongo: {
    uri: string;
    dnsServers: string[];
    maxPoolSize: number;
    minPoolSize: number;
    maxConnecting: number;
    maxIdleTimeMS: number;
    waitQueueTimeoutMS: number;
    serverSelectionTimeoutMS: number;
    connectTimeoutMS: number;
    autoIndex: boolean;
  };
  security: {
    hasJwtSecret: boolean;
    cronSecret: string | null;
    rawCronSecret: string;
    encryptionSecret: string | null;
    tokenRotationKeys: string[];
    rateLimitHmacSecret: string | null;
    trustProxyHeaders: boolean;
    trustCloudflareIpHeader: boolean;
    csrfTrustedOrigins: string[];
  };
  sslcommerz: {
    mode: "sandbox" | "live" | "";
    isLiveFlag: boolean;
    storeId: string;
    storePassword: string;
    sandboxStoreId: string;
    sandboxStorePassword: string;
    liveStoreId: string;
    liveStorePassword: string;
    timeoutMs: number;
    sessionTtlMinutes: number;
    orderGraceMinutes: number;
    supportedChannels: string[];
  };
  courier: {
    mode: "mock" | "live" | "";
    steadfastLiveBookingEnabled: boolean;
    steadfastWebhookToken: string;
    steadfast: {
      apiKey: string;
      secretKey: string;
      baseUrl: string;
      webhookToken: string;
    };
    pathao: {
      clientId: string;
      clientSecret: string;
      username: string;
      password: string;
      storeId: string;
      baseUrl: string;
      cityId: string;
      zoneId: string;
      itemWeight: number;
      webhookSecret: string;
    };
    redx: {
      apiToken: string;
      baseUrl: string;
      areaId: string;
      areaName: string;
      pickupStoreId: string;
      webhookSecret: string;
    };
    ecourier: {
      apiKey: string;
      apiSecret: string;
      userId: string;
      baseUrl: string;
      packageCode: string;
      webhookSecret: string;
    };
  };
  cloudinary: {
    cloudName: string;
    publicCloudName: string;
    apiKey: string;
    apiSecret: string;
    deliveryDomain: string;
    catalogImageDomain: string;
    configured: boolean;
  };
  email: {
    resendApiKey: string;
    resendWebhookSecret: string;
    from: string;
    replyTo: string;
    adminEmail: string;
    safeTestEmail: string;
  };
  meta: {
    suiteEnabled: boolean;
    disableRoutesFlag: boolean;
    pixelId: string;
    capiAccessToken: string;
    adAccountId: string;
    businessId: string;
    appId: string;
    appSecret: string;
    catalogFeedKey: string;
    marketingApiToken: string;
    graphApiVersion: string;
    eventLogTtlSeconds: number;
  };
  observability: {
    /** Sentry DSN; null turns error reporting off. Never logged. */
    sentryDsn: string | null;
    /** Sentry environment tag: SENTRY_ENVIRONMENT, else NODE_ENV. */
    sentryEnvironment: string;
  };
}

export function resolveSiteUrlFromEnv(
  rawEnv: RawEnv = process.env,
  fallback = DEFAULT_STOREFRONT_SITE_URL
): string {
  return (
    normalizeUrl(rawEnv.NEXT_PUBLIC_SITE_URL) ||
    normalizeUrl(rawEnv.SITE_URL) ||
    normalizeUrl(rawEnv.NEXT_PUBLIC_APP_URL) ||
    normalizeUrl(rawEnv.NEXT_PUBLIC_BASE_URL) ||
    fallback
  );
}

export function resolveJwtSecret(rawEnv: RawEnv = process.env): string {
  const value = trimmed(rawEnv.JWT_SECRET);
  if (value) return value;
  if (resolveAppEnvironment(rawEnv.NODE_ENV) === "production") {
    throw new Error(
      "JWT_SECRET is required in production. Set a unique 64+ character secret before deploying."
    );
  }
  return DEV_JWT_FALLBACK;
}

export function isMetaSuiteEnabledFromEnv(rawEnv: RawEnv = process.env): boolean {
  if (trimmed(rawEnv.NEXT_PUBLIC_DISABLE_META_ROUTES).toLowerCase() === "true") return false;
  return true;
}

export function resolveEnvPixelId(rawEnv: RawEnv = process.env): string {
  return (
    trimmed(rawEnv.NEXT_PUBLIC_FACEBOOK_PIXEL_ID) ||
    trimmed(rawEnv.META_PIXEL_ID)
  );
}

export function resolveEnvMetaToken(rawEnv: RawEnv = process.env): string {
  return trimmed(rawEnv.META_MARKETING_API_TOKEN);
}

export interface DeploymentInfo {
  /** Coolify application ID (COOLIFY_RESOURCE_UUID), first 8 characters. null when not on Coolify. */
  appId: string | null;
  /** Git commit of this build, first 7 characters. Coolify provides SOURCE_COMMIT at runtime. */
  commit: string | null;
}

/** Reports `value` shortened to `length` only when it matches `pattern`; anything else is null. */
function shortId(value: string | undefined, pattern: RegExp, length: number): string | null {
  const clean = trimmed(value).toLowerCase();
  return pattern.test(clean) ? clean.slice(0, length) : null;
}

const APP_ID_PATTERN = /^[a-z0-9]+$/;
/** A real git SHA: hex only, so placeholders such as "unknown" or "head" are not shown as a commit. */
const COMMIT_SHA_PATTERN = /^[0-9a-f]{7,40}$/;

export function resolveDeploymentInfo(rawEnv: RawEnv = process.env): DeploymentInfo {
  return {
    appId: shortId(rawEnv.COOLIFY_RESOURCE_UUID, APP_ID_PATTERN, 8),
    commit: shortId(rawEnv.SOURCE_COMMIT || rawEnv.GIT_COMMIT_SHA, COMMIT_SHA_PATTERN, 7),
  };
}

/**
 * Builds a typed, NaN-proof server configuration snapshot from `rawEnv`
 * (defaults to `process.env`, evaluated dynamically so tests mutating env work).
 */
export function getServerConfig(rawEnv: RawEnv = process.env): ServerConfig {
  const appEnv: AppEnvironment = resolveAppEnvironment(rawEnv.NODE_ENV);
  const nodeEnv = trimmed(rawEnv.NODE_ENV) || "development";
  const isProduction = appEnv === "production";

  const jwtSecret = trimmed(rawEnv.JWT_SECRET);
  const rawCronSecret = trimmed(rawEnv.CRON_SECRET);
  // Never falls back to JWT_SECRET: the cron secret is handed to schedulers.
  const cronSecret = rawCronSecret || null;
  const encryptionSecret =
    trimmed(rawEnv.META_TOKEN_ENCRYPTION_KEY) ||
    trimmed(rawEnv.ENCRYPTION_KEY) ||
    jwtSecret ||
    null;

  const siteUrl = resolveSiteUrlFromEnv(rawEnv, DEFAULT_STOREFRONT_SITE_URL);
  const maxPoolSize = parseBoundedInt(
    rawEnv.MONGODB_MAX_POOL_SIZE,
    MONGO_POOL_DEFAULTS.maxPoolSize,
    1,
    200
  );
  const minPoolSize = Math.min(
    parseBoundedInt(rawEnv.MONGODB_MIN_POOL_SIZE, MONGO_POOL_DEFAULTS.minPoolSize, 0, 100),
    maxPoolSize
  );

  const sslModeRaw = trimmed(rawEnv.SSLCOMMERZ_MODE).toLowerCase();
  const sslMode = sslModeRaw === "live" || sslModeRaw === "sandbox" ? sslModeRaw : "";
  const courierModeRaw = trimmed(rawEnv.COURIER_MODE).toLowerCase();
  const courierMode = courierModeRaw === "live" || courierModeRaw === "mock" ? courierModeRaw : "";

  const steadfastApiKey = trimmed(rawEnv.STEADFAST_API_KEY);
  const steadfastSecretKey = trimmed(rawEnv.STEADFAST_SECRET_KEY);
  const steadfastWebhookToken =
    trimmed(rawEnv.STEADFAST_WEBHOOK_TOKEN) || trimmed(rawEnv.STEADFAST_WEBHOOK_SECRET);

  const cloudName = trimmed(rawEnv.CLOUDINARY_CLOUD_NAME);
  const apiKey = trimmed(rawEnv.CLOUDINARY_API_KEY);
  const apiSecret = trimmed(rawEnv.CLOUDINARY_API_SECRET);

  return {
    deployment: resolveDeploymentInfo(rawEnv),
    env: {
      appEnv,
      nodeEnv,
      isProduction,
      nodeEnvIsProduction: nodeEnv === "production",
      port: parseBoundedInt(rawEnv.PORT, 3000, 1, 65535),
      primaryTenantId: trimmed(rawEnv.PRIMARY_TENANT_ID) || "angkon-main",
      tenantId: trimmed(rawEnv.PRIMARY_TENANT_ID) || "angkon-main",
      disableInProcessWorkers: parseBool(rawEnv.DISABLE_IN_PROCESS_WORKERS, false),
      isVercel: Boolean(trimmed(rawEnv.VERCEL)),
      vercelEnv: trimmed(rawEnv.VERCEL_ENV) || appEnv,
      vercelRegion: trimmed(rawEnv.VERCEL_REGION) || "local",
      nextRuntime: trimmed(rawEnv.NEXT_RUNTIME) || "nodejs",
      isTestRunner:
        nodeEnv === "test" || Boolean(trimmed(rawEnv.VITEST)) || Boolean(trimmed(rawEnv.JEST_WORKER_ID)),
    },
    urls: {
      siteUrl,
      apexSiteUrl: DEFAULT_APEX_SITE_URL,
      callbackBaseUrl: normalizeUrl(rawEnv.PAYMENT_CALLBACK_BASE_URL) || siteUrl,
      explicitCallbackBaseUrl: normalizeUrl(rawEnv.PAYMENT_CALLBACK_BASE_URL),
      ipnBaseUrl: normalizeUrl(rawEnv.PAYMENT_IPN_BASE_URL),
      emailSiteUrl: normalizeUrl(rawEnv.EMAIL_SITE_URL) || DEFAULT_APEX_SITE_URL,
      metaCatalogBaseUrl: normalizeUrl(rawEnv.META_CATALOG_BASE_URL),
    },
    mongo: {
      uri:
        trimmed(rawEnv.MONGODB_URI) ||
        trimmed(rawEnv.MONGODB_URL) ||
        trimmed(rawEnv.DATABASE_URL),
      dnsServers: trimmed(rawEnv.MONGODB_DNS_SERVERS)
        .split(/[,;]/)
        .map((s) => s.trim())
        .filter(Boolean),
      maxPoolSize,
      minPoolSize,
      maxConnecting: parseBoundedInt(
        rawEnv.MONGODB_MAX_CONNECTING,
        MONGO_POOL_DEFAULTS.maxConnecting,
        1,
        50
      ),
      maxIdleTimeMS: parseBoundedInt(
        rawEnv.MONGODB_MAX_IDLE_TIME_MS,
        MONGO_POOL_DEFAULTS.maxIdleTimeMS,
        1000,
        3_600_000
      ),
      waitQueueTimeoutMS: parseBoundedInt(
        rawEnv.MONGODB_WAIT_QUEUE_TIMEOUT_MS,
        MONGO_POOL_DEFAULTS.waitQueueTimeoutMS,
        1000,
        3_600_000
      ),
      serverSelectionTimeoutMS: parseBoundedInt(
        rawEnv.MONGODB_SERVER_SELECTION_TIMEOUT_MS,
        MONGO_POOL_DEFAULTS.serverSelectionTimeoutMS,
        1000,
        3_600_000
      ),
      connectTimeoutMS: parseBoundedInt(
        rawEnv.MONGODB_CONNECT_TIMEOUT_MS,
        MONGO_POOL_DEFAULTS.connectTimeoutMS,
        1000,
        3_600_000
      ),
      autoIndex: nodeEnv !== "production",
    },
    security: {
      hasJwtSecret: Boolean(jwtSecret),
      cronSecret,
      rawCronSecret,
      encryptionSecret,
      tokenRotationKeys: trimmed(rawEnv.META_TOKEN_ROTATION_KEYS)
        .split(/[,;]/)
        .map((s) => s.trim())
        .filter(Boolean),
      rateLimitHmacSecret: trimmed(rawEnv.RATE_LIMIT_HMAC_SECRET) || null,
      trustProxyHeaders: trimmed(rawEnv.TRUST_PROXY_HEADERS).toLowerCase() !== "false",
      trustCloudflareIpHeader: parseBool(rawEnv.TRUST_CLOUDFLARE_IP_HEADER, false),
      csrfTrustedOrigins: trimmed(rawEnv.CSRF_TRUSTED_ORIGINS)
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean),
    },
    sslcommerz: {
      mode: sslMode,
      isLiveFlag: parseBool(rawEnv.SSLCOMMERZ_IS_LIVE, false),
      storeId: trimmed(rawEnv.SSLCOMMERZ_STORE_ID),
      storePassword: trimmed(rawEnv.SSLCOMMERZ_STORE_PASSWORD),
      sandboxStoreId: trimmed(rawEnv.SSLCOMMERZ_SANDBOX_STORE_ID),
      sandboxStorePassword: trimmed(rawEnv.SSLCOMMERZ_SANDBOX_STORE_PASSWORD),
      liveStoreId: trimmed(rawEnv.SSLCOMMERZ_LIVE_STORE_ID),
      liveStorePassword: trimmed(rawEnv.SSLCOMMERZ_LIVE_STORE_PASSWORD),
      timeoutMs: parseBoundedInt(rawEnv.SSLCOMMERZ_TIMEOUT_MS, 15000, 1000, 120_000),
      sessionTtlMinutes: parseBoundedInt(rawEnv.PAYMENT_SESSION_TTL_MINUTES, 240, 5, 10_080),
      orderGraceMinutes: parseBoundedInt(rawEnv.PAYMENT_ORDER_GRACE_MINUTES, 60, 5, 10_080),
      supportedChannels: trimmed(rawEnv.SSLCOMMERZ_SUPPORTED_CHANNELS)
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean),
    },
    courier: {
      mode: courierMode,
      steadfastLiveBookingEnabled: parseBool(rawEnv.STEADFAST_LIVE_BOOKING_ENABLED, false),
      steadfastWebhookToken,
      steadfast: {
        apiKey: steadfastApiKey,
        secretKey: steadfastSecretKey,
        baseUrl: normalizeUrl(rawEnv.STEADFAST_BASE_URL) || DEFAULT_STEADFAST_BASE_URL,
        webhookToken: steadfastWebhookToken,
      },
      pathao: {
        clientId: trimmed(rawEnv.PATHAO_CLIENT_ID),
        clientSecret: trimmed(rawEnv.PATHAO_CLIENT_SECRET),
        username: trimmed(rawEnv.PATHAO_USERNAME),
        password: trimmed(rawEnv.PATHAO_PASSWORD),
        storeId: trimmed(rawEnv.PATHAO_STORE_ID),
        baseUrl: normalizeUrl(rawEnv.PATHAO_BASE_URL) || DEFAULT_PATHAO_BASE_URL,
        cityId: trimmed(rawEnv.PATHAO_CITY_ID),
        zoneId: trimmed(rawEnv.PATHAO_ZONE_ID),
        itemWeight: parseBoundedFloat(rawEnv.PATHAO_ITEM_WEIGHT, 0.5, 0.01, 100),
        webhookSecret: trimmed(rawEnv.PATHAO_WEBHOOK_SECRET),
      },
      redx: {
        apiToken: trimmed(rawEnv.REDX_API_TOKEN),
        baseUrl: normalizeUrl(rawEnv.REDX_BASE_URL) || DEFAULT_REDX_BASE_URL,
        areaId: trimmed(rawEnv.REDX_AREA_ID),
        areaName: trimmed(rawEnv.REDX_AREA_NAME),
        pickupStoreId: trimmed(rawEnv.REDX_PICKUP_STORE_ID),
        webhookSecret: trimmed(rawEnv.REDX_WEBHOOK_SECRET),
      },
      ecourier: {
        apiKey: trimmed(rawEnv.ECOURIER_API_KEY),
        apiSecret: trimmed(rawEnv.ECOURIER_API_SECRET),
        userId: trimmed(rawEnv.ECOURIER_USER_ID),
        baseUrl: normalizeUrl(rawEnv.ECOURIER_BASE_URL) || DEFAULT_ECOURIER_BASE_URL,
        packageCode: trimmed(rawEnv.ECOURIER_PACKAGE_CODE) || "#2416",
        webhookSecret: trimmed(rawEnv.ECOURIER_WEBHOOK_SECRET),
      },
    },
    cloudinary: {
      cloudName,
      publicCloudName: trimmed(rawEnv.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME),
      apiKey,
      apiSecret,
      deliveryDomain: trimmed(rawEnv.NEXT_PUBLIC_CLOUDINARY_DELIVERY_DOMAIN),
      catalogImageDomain: trimmed(rawEnv.META_CATALOG_IMAGE_DOMAIN),
      configured: Boolean(cloudName && apiKey && apiSecret),
    },
    email: {
      resendApiKey: trimmed(rawEnv.RESEND_API_KEY),
      resendWebhookSecret: trimmed(rawEnv.RESEND_WEBHOOK_SECRET),
      from: trimmed(rawEnv.EMAIL_FROM) || DEFAULT_EMAIL_FROM,
      replyTo: trimmed(rawEnv.EMAIL_REPLY_TO),
      adminEmail: trimmed(rawEnv.ADMIN_EMAIL),
      safeTestEmail: trimmed(rawEnv.SAFE_TEST_EMAIL),
    },
    meta: {
      suiteEnabled: isMetaSuiteEnabledFromEnv(rawEnv),
      disableRoutesFlag: parseBool(rawEnv.NEXT_PUBLIC_DISABLE_META_ROUTES, false),
      pixelId: resolveEnvPixelId(rawEnv),
      capiAccessToken: trimmed(rawEnv.META_CAPI_ACCESS_TOKEN),
      adAccountId: trimmed(rawEnv.META_AD_ACCOUNT_ID),
      businessId: trimmed(rawEnv.META_BUSINESS_ID),
      appId: trimmed(rawEnv.META_APP_ID),
      appSecret: trimmed(rawEnv.META_APP_SECRET),
      catalogFeedKey: trimmed(rawEnv.META_CATALOG_FEED_KEY),
      marketingApiToken: resolveEnvMetaToken(rawEnv),
      graphApiVersion: trimmed(rawEnv.META_GRAPH_API_VERSION) || "v22.0",
      eventLogTtlSeconds: parseBoundedInt(
        rawEnv.META_EVENT_LOG_TTL_SECONDS,
        7_776_000,
        60,
        315_360_000
      ),
    },
    observability: {
      sentryDsn: trimmed(rawEnv.SENTRY_DSN) || null,
      sentryEnvironment: trimmed(rawEnv.SENTRY_ENVIRONMENT) || nodeEnv,
    },
  };
}
