import { z } from "zod";
import {
  parseMongoUri,
  resolveAppEnvironment,
  validateDatabaseConnection,
  type AppEnvironment,
} from "./app-environment";

const emptyToUndefined = (value: unknown): unknown => {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  return trimmed === "" || trimmed === "undefined" ? undefined : trimmed;
};

const optionalTrimmedString = z.preprocess(emptyToUndefined, z.string().optional());

const optionalLowerEnum = <const T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() ? value.trim().toLowerCase() : undefined),
    z.enum(values).optional()
  );

const optionalHttpUrl = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .refine((val) => {
      try {
        const parsed = new URL(val);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    }, "Must be a valid http:// or https:// URL")
    .optional()
);

const optionalBooleanString = z.preprocess(
  (value) => (typeof value === "string" && value.trim() ? value.trim().toLowerCase() : undefined),
  z.enum(["true", "false"]).optional()
);

const optionalPositiveInt = (defaultValue: number, max = 3_600_000) =>
  z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().positive().max(max).default(defaultValue)
  );

const optionalPositiveFloat = (defaultValue: number, max = 1000) =>
  z.preprocess(
    emptyToUndefined,
    z.coerce.number().positive().max(max).default(defaultValue)
  );

const optionalNonNegativeInt = (defaultValue: number, max = 1000) =>
  z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(0).max(max).default(defaultValue)
  );

const optionalMongoUri = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .superRefine((val, ctx) => {
      try {
        parseMongoUri(val);
      } catch (err) {
        ctx.addIssue({
          code: "custom",
          message: err instanceof Error ? err.message : "Invalid MongoDB URI",
        });
      }
    })
    .optional()
);

const DEV_JWT_FALLBACK = "angkon_local_dev_only_jwt_secret_change_me";

/**
 * Secret values that have been committed to this repository (source, scripts,
 * tests, docs). They are public, so production refuses to start with any of
 * them as JWT_SECRET or CRON_SECRET.
 */
const KNOWN_PUBLIC_SECRETS = new Set([
  DEV_JWT_FALLBACK,
  "angkon_secure_jwt_secret_2026",
  "angkon_catalog_secret_key_2026_fallback",
  "angkon_meta_secure_token_secret_key_2026_primary",
  "35c6873774cfc2f4ca50ec33e8035e8db6f326a0c13c452527c57c5439dadbabc29b834bc77365846171055743c5d1d38c7d5a078c88b7b691199f57d78bdb92",
  "angkon-test-jwt-secret-key-at-least-32-chars",
  "7f8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f",
  "local-development-cron-secret-123456",
]);

/**
 * Zod environment schema modeled on ShaplaTrade's startup config validation.
 * Validates structure, types, bounds, and URL/URI syntax without leaking raw values.
 */
export const serverEnvSchema = z.object({
  // 1. Application & Database
  NODE_ENV: z.preprocess(
    (value) => (typeof value === "string" && value.trim() ? value.trim().toLowerCase() : "development"),
    z.enum(["development", "production", "test"])
  ),
  PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(65535).default(3000)),
  PRIMARY_TENANT_ID: optionalTrimmedString,
  DISABLE_IN_PROCESS_WORKERS: optionalBooleanString,
  // Set by the platform, never by hand. Reported (shortened) by /api/health.
  COOLIFY_RESOURCE_UUID: optionalTrimmedString,
  SOURCE_COMMIT: optionalTrimmedString,
  GIT_COMMIT_SHA: optionalTrimmedString,

  DATABASE_URL: optionalMongoUri,
  MONGODB_URI: optionalMongoUri,
  MONGODB_URL: optionalMongoUri,
  MONGODB_DNS_SERVERS: optionalTrimmedString,

  MONGODB_MAX_POOL_SIZE: optionalPositiveInt(5, 200),
  MONGODB_MIN_POOL_SIZE: optionalNonNegativeInt(0, 100),
  MONGODB_MAX_CONNECTING: optionalPositiveInt(2, 50),
  MONGODB_MAX_IDLE_TIME_MS: optionalPositiveInt(30000),
  MONGODB_WAIT_QUEUE_TIMEOUT_MS: optionalPositiveInt(5000),
  MONGODB_SERVER_SELECTION_TIMEOUT_MS: optionalPositiveInt(10000),
  MONGODB_CONNECT_TIMEOUT_MS: optionalPositiveInt(10000),

  // 2. Canonical URLs
  NEXT_PUBLIC_SITE_URL: optionalHttpUrl,
  NEXT_PUBLIC_BASE_URL: optionalHttpUrl,
  NEXT_PUBLIC_APP_URL: optionalHttpUrl,
  SITE_URL: optionalHttpUrl,
  EMAIL_SITE_URL: optionalHttpUrl,
  META_CATALOG_BASE_URL: optionalHttpUrl,
  PAYMENT_CALLBACK_BASE_URL: optionalHttpUrl,
  PAYMENT_IPN_BASE_URL: optionalHttpUrl,

  // 3. Security & Reverse Proxy
  JWT_SECRET: optionalTrimmedString,
  CRON_SECRET: optionalTrimmedString,
  META_TOKEN_ENCRYPTION_KEY: optionalTrimmedString,
  META_TOKEN_ROTATION_KEYS: optionalTrimmedString,
  ENCRYPTION_KEY: optionalTrimmedString,
  RATE_LIMIT_HMAC_SECRET: optionalTrimmedString,

  // Error reporting (server only). Unset = nothing is sent anywhere.
  SENTRY_DSN: optionalHttpUrl,
  SENTRY_ENVIRONMENT: optionalTrimmedString,
  TRUST_PROXY_HEADERS: optionalBooleanString,
  TRUST_CLOUDFLARE_IP_HEADER: optionalBooleanString,
  CSRF_TRUSTED_ORIGINS: optionalTrimmedString,

  // 4. SSLCOMMERZ Payment Gateway
  SSLCOMMERZ_MODE: optionalLowerEnum(["sandbox", "live"]),
  SSLCOMMERZ_IS_LIVE: optionalBooleanString,
  SSLCOMMERZ_SANDBOX_STORE_ID: optionalTrimmedString,
  SSLCOMMERZ_SANDBOX_STORE_PASSWORD: optionalTrimmedString,
  SSLCOMMERZ_LIVE_STORE_ID: optionalTrimmedString,
  SSLCOMMERZ_LIVE_STORE_PASSWORD: optionalTrimmedString,
  SSLCOMMERZ_STORE_ID: optionalTrimmedString,
  SSLCOMMERZ_STORE_PASSWORD: optionalTrimmedString,
  SSLCOMMERZ_SUPPORTED_CHANNELS: optionalTrimmedString,
  SSLCOMMERZ_TIMEOUT_MS: optionalPositiveInt(15000, 120_000),
  PAYMENT_SESSION_TTL_MINUTES: optionalPositiveInt(240, 10_080),
  PAYMENT_ORDER_GRACE_MINUTES: optionalPositiveInt(60, 10_080),

  // 5. Couriers & Logistics
  COURIER_MODE: optionalLowerEnum(["mock", "live"]),
  STEADFAST_LIVE_BOOKING_ENABLED: optionalBooleanString,
  STEADFAST_API_KEY: optionalTrimmedString,
  STEADFAST_SECRET_KEY: optionalTrimmedString,
  STEADFAST_BASE_URL: optionalHttpUrl,
  STEADFAST_WEBHOOK_TOKEN: optionalTrimmedString,
  STEADFAST_WEBHOOK_SECRET: optionalTrimmedString,

  PATHAO_BASE_URL: optionalHttpUrl,
  PATHAO_CLIENT_ID: optionalTrimmedString,
  PATHAO_CLIENT_SECRET: optionalTrimmedString,
  PATHAO_USERNAME: optionalTrimmedString,
  PATHAO_PASSWORD: optionalTrimmedString,
  PATHAO_STORE_ID: optionalTrimmedString,
  PATHAO_CITY_ID: optionalTrimmedString,
  PATHAO_ZONE_ID: optionalTrimmedString,
  PATHAO_ITEM_WEIGHT: optionalPositiveFloat(0.5, 100),
  PATHAO_WEBHOOK_SECRET: optionalTrimmedString,

  REDX_BASE_URL: optionalHttpUrl,
  REDX_API_TOKEN: optionalTrimmedString,
  REDX_AREA_ID: optionalTrimmedString,
  REDX_AREA_NAME: optionalTrimmedString,
  REDX_PICKUP_STORE_ID: optionalTrimmedString,
  REDX_WEBHOOK_SECRET: optionalTrimmedString,

  ECOURIER_BASE_URL: optionalHttpUrl,
  ECOURIER_API_KEY: optionalTrimmedString,
  ECOURIER_API_SECRET: optionalTrimmedString,
  ECOURIER_USER_ID: optionalTrimmedString,
  ECOURIER_PACKAGE_CODE: optionalTrimmedString,
  ECOURIER_WEBHOOK_SECRET: optionalTrimmedString,

  // 6. Cloudinary CDN
  CLOUDINARY_CLOUD_NAME: optionalTrimmedString,
  NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: optionalTrimmedString,
  CLOUDINARY_API_KEY: optionalTrimmedString,
  CLOUDINARY_API_SECRET: optionalTrimmedString,
  NEXT_PUBLIC_CLOUDINARY_DELIVERY_DOMAIN: optionalTrimmedString,
  META_CATALOG_IMAGE_DOMAIN: optionalTrimmedString,

  // 7. Resend Email
  RESEND_API_KEY: optionalTrimmedString,
  RESEND_WEBHOOK_SECRET: optionalTrimmedString,
  EMAIL_FROM: optionalTrimmedString,
  EMAIL_REPLY_TO: optionalTrimmedString,
  ADMIN_EMAIL: optionalTrimmedString,
  SAFE_TEST_EMAIL: optionalTrimmedString,

  // 8. Meta Pixel, CAPI & Catalog
  NEXT_PUBLIC_FACEBOOK_PIXEL_ID: optionalTrimmedString,
  META_PIXEL_ID: optionalTrimmedString,
  META_CAPI_ACCESS_TOKEN: optionalTrimmedString,
  META_AD_ACCOUNT_ID: optionalTrimmedString,
  META_BUSINESS_ID: optionalTrimmedString,
  META_APP_ID: optionalTrimmedString,
  META_APP_SECRET: optionalTrimmedString,
  META_CATALOG_FEED_KEY: optionalTrimmedString,
  META_MARKETING_API_TOKEN: optionalTrimmedString,
  META_GRAPH_API_VERSION: optionalTrimmedString,
  META_EVENT_LOG_TTL_SECONDS: optionalPositiveInt(7_776_000, 315_360_000),
  NEXT_PUBLIC_DISABLE_META_ROUTES: optionalBooleanString,
});

export type ValidatedServerEnv = z.infer<typeof serverEnvSchema>;

export interface SafeEnvSummary {
  valid: boolean;
  environment: AppEnvironment;
  nodeEnv: string;
  port: number;
  hasDatabaseUrl: boolean;
  hasJwtSecret: boolean;
  hasCronSecret: boolean;
  hasEncryptionKey: boolean;
  hasCloudinary: boolean;
  hasDnsOverride: boolean;
  issueCount: number;
  issues: string[];
  warningCount: number;
  warnings: string[];
}

export interface EnvValidationResult {
  valid: boolean;
  environment: AppEnvironment;
  errors: Record<string, string[]>;
  config?: ValidatedServerEnv;
  summary: SafeEnvSummary;
}

function addFieldError(errors: Record<string, string[]>, field: string, message: string): void {
  if (!errors[field]) errors[field] = [];
  if (!errors[field].includes(message)) {
    errors[field].push(message);
  }
}

/** Settings that no longer exist. A value left in the environment is ignored. */
const REMOVED_ENV_VARS = [
  "APP_ENVIRONMENT",
  "TENANT_ID",
  "FORCE_LIVE_COURIER_TEST",
  "ALLOW_PROD_CLOUDINARY_MUTATIONS",
  "ENABLE_REAL_EMAIL",
  "ENABLE_PRODUCTION_META_EVENTS",
  "NEXT_PUBLIC_META_PIXEL_ID",
  "META_ACCESS_TOKEN",
  "META_CATALOG_API_TOKEN",
  "DISABLE_META_SUITE",
  "ENABLE_META_SUITE",
] as const;

function collectEnvWarnings(
  rawEnv: NodeJS.ProcessEnv | Record<string, string | undefined>
): string[] {
  const warnings: string[] = [];

  if (rawEnv.NEXT_PUBLIC_ENABLE_META_ROUTES !== undefined && rawEnv.NEXT_PUBLIC_ENABLE_META_ROUTES.trim() !== "") {
    warnings.push(
      "NEXT_PUBLIC_ENABLE_META_ROUTES is unused; set NEXT_PUBLIC_DISABLE_META_ROUTES=false (or true to disable Meta routes)."
    );
  }
  if (rawEnv.ADMIN_USERNAME?.trim() || rawEnv.ADMIN_PASSWORD?.trim()) {
    warnings.push(
      "ADMIN_USERNAME / ADMIN_PASSWORD are unused legacy variables; admin login authenticates against MongoDB User accounts."
    );
  }
  const removed = REMOVED_ENV_VARS.filter((name) => rawEnv[name]?.trim());
  if (removed.length > 0) {
    warnings.push(`${removed.join(", ")}: removed settings, ignored. Delete them from the environment.`);
  }
  if (rawEnv.NEXTAUTH_URL?.trim()) {
    warnings.push(
      "NEXTAUTH_URL is unused legacy configuration (NextAuth is not installed); use NEXT_PUBLIC_SITE_URL instead."
    );
  }

  const serverCloud = rawEnv.CLOUDINARY_CLOUD_NAME?.trim();
  const publicCloud = rawEnv.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME?.trim();
  if (serverCloud && publicCloud && serverCloud !== publicCloud) {
    warnings.push(
      "CLOUDINARY_CLOUD_NAME and NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME differ; both should match your active Cloudinary cloud."
    );
  }

  const sslMode = rawEnv.SSLCOMMERZ_MODE?.trim().toLowerCase();
  const sslIsLive = rawEnv.SSLCOMMERZ_IS_LIVE?.trim().toLowerCase();
  if (
    (sslMode === "live" && sslIsLive === "false") ||
    (sslMode === "sandbox" && sslIsLive === "true")
  ) {
    warnings.push(
      `Conflicting SSLCOMMERZ_MODE=${sslMode} and SSLCOMMERZ_IS_LIVE=${sslIsLive}; SSLCOMMERZ_MODE takes precedence.`
    );
  }

  return warnings;
}

/**
 * Validates server environment variables with Zod plus cross-field rules.
 * Never returns or logs raw secret values.
 *
 * Strict everywhere (ShaplaTrade style): DATABASE_URL and a JWT_SECRET of at
 * least 16 characters are required in development and production alike.
 * Production also rejects the built-in development JWT fallback.
 * Pass `{ strict: false }` to check syntax only (used during `next build`).
 */
export function validateServerEnv(
  rawEnv: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
  options: { strict?: boolean } = {}
): EnvValidationResult {
  const parsed = serverEnvSchema.safeParse(rawEnv);
  const errors: Record<string, string[]> = {};

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.path.length > 0 ? issue.path.join(".") : "_root";
      addFieldError(errors, key, issue.message);
    }
  }

  const data = parsed.success ? parsed.data : undefined;
  const environment = resolveAppEnvironment(rawEnv.NODE_ENV);
  const strict = options.strict ?? rawEnv.NEXT_PHASE !== "phase-production-build";

  // Validate database URI consistency without reading global env unless rawEnv === process.env
  const dbCandidates = [rawEnv.DATABASE_URL, rawEnv.MONGODB_URI, rawEnv.MONGODB_URL].filter(
    (v) => typeof v === "string" && v.trim().length > 0
  );
  if (rawEnv === process.env && dbCandidates.length > 0) {
    const dbCheck = validateDatabaseConnection();
    if (!dbCheck.valid && dbCheck.error) {
      addFieldError(errors, "DATABASE_URL", dbCheck.error);
    }
  } else if (dbCandidates.length > 1) {
    try {
      const parsedUris = dbCandidates.map((u) => parseMongoUri(u!));
      const first = parsedUris[0];
      for (let i = 1; i < parsedUris.length; i++) {
        if (parsedUris[i].host !== first.host || parsedUris[i].databaseName !== first.databaseName) {
          addFieldError(
            errors,
            "DATABASE_URL",
            "Conflicting database connection strings across DATABASE_URL / MONGODB_URI / MONGODB_URL."
          );
          break;
        }
      }
    } catch {
      // Syntax issues already captured by serverEnvSchema
    }
  }

  const minPool = Number(rawEnv.MONGODB_MIN_POOL_SIZE ?? 0);
  const maxPool = Number(rawEnv.MONGODB_MAX_POOL_SIZE ?? 5);
  if (
    Number.isFinite(minPool) &&
    Number.isFinite(maxPool) &&
    rawEnv.MONGODB_MIN_POOL_SIZE?.trim() &&
    rawEnv.MONGODB_MAX_POOL_SIZE?.trim() &&
    minPool > maxPool
  ) {
    addFieldError(
      errors,
      "MONGODB_MIN_POOL_SIZE",
      "MONGODB_MIN_POOL_SIZE cannot exceed MONGODB_MAX_POOL_SIZE"
    );
  }

  const jwtSecret = rawEnv.JWT_SECRET?.trim() || "";
  if (strict) {
    if (!jwtSecret) {
      addFieldError(errors, "JWT_SECRET", "JWT_SECRET is required");
    } else if (jwtSecret.length < 16) {
      addFieldError(errors, "JWT_SECRET", "JWT_SECRET must be at least 16 characters");
    } else if (environment === "production" && jwtSecret === DEV_JWT_FALLBACK) {
      addFieldError(errors, "JWT_SECRET", "JWT_SECRET must not be the development fallback in production");
    } else if (environment === "production" && KNOWN_PUBLIC_SECRETS.has(jwtSecret)) {
      addFieldError(errors, "JWT_SECRET", "JWT_SECRET is a value committed to the repository; generate a new one");
    }
    if (environment === "production") {
      // The cron secret travels to schedulers; it must never be the JWT signing key.
      const cronSecret = rawEnv.CRON_SECRET?.trim() || "";
      if (!cronSecret) {
        addFieldError(errors, "CRON_SECRET", "CRON_SECRET is required in production");
      } else if (cronSecret.length < 16) {
        addFieldError(errors, "CRON_SECRET", "CRON_SECRET must be at least 16 characters");
      } else if (cronSecret === jwtSecret) {
        addFieldError(errors, "CRON_SECRET", "CRON_SECRET must differ from JWT_SECRET");
      } else if (KNOWN_PUBLIC_SECRETS.has(cronSecret)) {
        addFieldError(errors, "CRON_SECRET", "CRON_SECRET is a value committed to the repository; generate a new one");
      }
    }
    if (dbCandidates.length === 0) {
      addFieldError(errors, "DATABASE_URL", "DATABASE_URL (or MONGODB_URI / MONGODB_URL) is required");
    }
  } else if (jwtSecret && jwtSecret.length < 16) {
    addFieldError(errors, "JWT_SECRET", "JWT_SECRET must be at least 16 characters");
  }

  const warnings = collectEnvWarnings(rawEnv);
  const issueMessages = Object.entries(errors).flatMap(([field, msgs]) =>
    msgs.map((msg) => `${field}: ${msg}`)
  );

  const valid = issueMessages.length === 0;
  const summary: SafeEnvSummary = {
    valid,
    environment,
    nodeEnv: data?.NODE_ENV || String(rawEnv.NODE_ENV || "development"),
    port: data?.PORT ?? 3000,
    hasDatabaseUrl: dbCandidates.length > 0,
    hasJwtSecret: Boolean(jwtSecret),
    hasCronSecret: Boolean(rawEnv.CRON_SECRET?.trim()),
    hasEncryptionKey: Boolean(
      rawEnv.META_TOKEN_ENCRYPTION_KEY?.trim() || rawEnv.ENCRYPTION_KEY?.trim() || jwtSecret
    ),
    hasCloudinary: Boolean(
      rawEnv.CLOUDINARY_CLOUD_NAME?.trim() &&
        rawEnv.CLOUDINARY_API_KEY?.trim() &&
        rawEnv.CLOUDINARY_API_SECRET?.trim()
    ),
    hasDnsOverride: Boolean(rawEnv.MONGODB_DNS_SERVERS?.trim()),
    issueCount: issueMessages.length,
    issues: issueMessages,
    warningCount: warnings.length,
    warnings,
  };

  return {
    valid,
    environment,
    errors,
    config: valid ? data : undefined,
    summary,
  };
}

/**
 * Formats environment validation errors into a human-readable multi-line string.
 */
export function formatEnvValidationErrors(errors: Record<string, string[]>): string {
  return Object.entries(errors)
    .map(([key, msgs]) => `  ${key}: ${msgs.join(", ")}`)
    .join("\n");
}

/**
 * Startup validation hook called from `instrumentation.ts`.
 *
 * Fails fast in every environment (ShaplaTrade style): an invalid or missing
 * required value stops the server with the list of variables to fix.
 * Values are never printed. During `next build` only syntax is checked.
 */
export function validateStartupEnv(): EnvValidationResult {
  const result = validateServerEnv(process.env);
  if (result.summary.warnings.length > 0 && process.env.NODE_ENV !== "test") {
    console.warn(`[ENV] Configuration warnings:\n  ${result.summary.warnings.join("\n  ")}`);
  }
  if (!result.valid) {
    const formatted = formatEnvValidationErrors(result.errors);
    console.error(`[ENV] Invalid environment variables:\n${formatted}`);
    throw new Error(`Invalid environment configuration (${result.environment}):\n${formatted}`);
  }
  return result;
}
