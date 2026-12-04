/**
 * ANGKON — Application environment and database resolution.
 *
 * Environment comes from NODE_ENV only (ShaplaTrade style):
 *   - `next dev`               -> NODE_ENV=development
 *   - `next build` / `start`   -> NODE_ENV=production
 *   - test runs                -> NODE_ENV=test
 * There is no APP_ENVIRONMENT, VERCEL_ENV or "preview" override.
 *
 * Single-database model: the app connects to exactly the database named in
 * DATABASE_URL (or MONGODB_URI / MONGODB_URL). It never rewrites, redirects or
 * blocks that choice. Choosing the right database is the operator's job.
 */

export type AppEnvironment = "production" | "development" | "test";

export const APP_ENVIRONMENTS: readonly AppEnvironment[] = [
  "production",
  "development",
  "test",
] as const;

/** Databases the project uses. The operator picks one in DATABASE_URL. */
export const SUPPORTED_APPLICATION_DATABASES = ["angkon_dev", "angkon"] as const;

export const ALL_SUPPORTED_DATABASES = ["angkon_dev", "angkon", "angkon_test"] as const;

export type SupportedDatabase = typeof ALL_SUPPORTED_DATABASES[number];

/**
 * Recommended database name per environment.
 *
 * Informational only: reported as `expectedDatabase` in diagnostics. It is
 * never used to change the database the app connects to.
 */
export const ENVIRONMENT_DATABASE_MAP: Record<AppEnvironment, string> = {
  production: "angkon",
  development: "angkon_dev",
  test: "angkon_test",
};

/**
 * Maps a NODE_ENV value to the app environment. Anything other than
 * "production" or "test" (including unset) is "development".
 */
export function resolveAppEnvironment(nodeEnv: string | undefined): AppEnvironment {
  const value = (nodeEnv || "").trim().toLowerCase();
  if (value === "production") return "production";
  if (value === "test") return "test";
  return "development";
}

/** Resolves the active application environment from NODE_ENV. */
export function getAppEnvironment(): AppEnvironment {
  return resolveAppEnvironment(process.env.NODE_ENV);
}

export function isProductionEnvironment(): boolean {
  return getAppEnvironment() === "production";
}

export function isDevelopmentEnvironment(): boolean {
  return getAppEnvironment() === "development";
}

export function isTestEnvironment(): boolean {
  return getAppEnvironment() === "test";
}

export interface ParsedMongoUri {
  protocol: string;
  host: string;
  databaseName: string;
  sanitizedUri: string;
}

/**
 * Parses and extracts database name and host from MongoDB connection URI without exposing credentials.
 */
export function parseMongoUri(rawUri: string): ParsedMongoUri {
  const uri = (rawUri || "").trim();
  if (!uri) {
    throw new Error("MongoDB connection URI is empty or not defined.");
  }

  const protocolMatch = uri.match(/^(mongodb(?:\+srv)?):\/\//);
  if (!protocolMatch) {
    throw new Error("Invalid MongoDB connection URI protocol. Must start with mongodb:// or mongodb+srv://");
  }
  const protocol = `${protocolMatch[1]}:`;

  try {
    const afterProto = uri.slice(protocolMatch[0].length);
    // Find path boundary (first slash after protocol)
    const pathIdx = afterProto.indexOf("/");
    const beforeSlash = pathIdx !== -1 ? afterProto.slice(0, pathIdx) : afterProto;
    const afterSlash = pathIdx !== -1 ? afterProto.slice(pathIdx + 1) : "";

    const atIdx = beforeSlash.lastIndexOf("@");
    const hostsPart = atIdx !== -1 ? beforeSlash.slice(atIdx + 1) : beforeSlash;
    const pathAndQuery = afterSlash.split("?")[0];
    const databaseName = pathAndQuery.split("/")[0].trim();

    if (!databaseName) {
      throw new Error("MongoDB connection URI does not specify a target database in its pathname.");
    }

    const sanitizedUri = `${protocol}//${hostsPart}/${databaseName}`;

    return {
      protocol,
      host: hostsPart,
      databaseName,
      sanitizedUri,
    };
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes("MongoDB")) {
      throw err;
    }
    throw new Error(`Failed to parse MongoDB connection URI: ${(err as Error).message}`);
  }
}

export interface DatabaseValidationResult {
  valid: boolean;
  environment: AppEnvironment;
  expectedDatabase: string;
  actualDatabase: string;
  isProductionDatabase: boolean;
  sanitizedHost: string;
  uri: string;
  error?: string;
}

/**
 * Validates the active database connection URI (ShaplaTrade single-DB style).
 *
 * Rules:
 * 1. Checks for conflicting connection variables (DATABASE_URL, MONGODB_URI, MONGODB_URL).
 * 2. Parses host and database name cleanly without exposing credentials.
 * 3. Uses the explicitly configured database in DATABASE_URL directly with zero
 *    silent database switching, rewriting, or environment-specific overrides.
 */
export function validateDatabaseConnection(
  explicitUri?: string,
  explicitEnv?: AppEnvironment
): DatabaseValidationResult {
  const env = explicitEnv || getAppEnvironment();
  const expectedDatabase = ENVIRONMENT_DATABASE_MAP[env];

  // Check conflicting variables if explicitUri is not provided
  if (!explicitUri) {
    const candidates = [
      { name: "DATABASE_URL", val: process.env.DATABASE_URL?.trim() },
      { name: "MONGODB_URI", val: process.env.MONGODB_URI?.trim() },
      { name: "MONGODB_URL", val: process.env.MONGODB_URL?.trim() },
    ].filter((c) => Boolean(c.val));

    if (candidates.length > 1) {
      let parsedList: { name: string; parsed: ParsedMongoUri }[];
      try {
        parsedList = candidates.map((c) => ({ name: c.name, parsed: parseMongoUri(c.val!) }));
      } catch (err: unknown) {
        return {
          valid: false,
          environment: env,
          expectedDatabase,
          actualDatabase: "",
          isProductionDatabase: false,
          sanitizedHost: "",
          uri: "",
          error: `Invalid database connection variable: ${(err as Error).message}`,
        };
      }

      const first = parsedList[0].parsed;
      for (let i = 1; i < parsedList.length; i++) {
        const other = parsedList[i];
        if (
          other.parsed.host !== first.host ||
          other.parsed.databaseName !== first.databaseName
        ) {
          const err = `Conflicting database connection strings: ${parsedList[0].name} points to "${first.databaseName}" on "${first.host}", but ${other.name} points to "${other.parsed.databaseName}" on "${other.parsed.host}". Set a single unambiguous connection variable.`;
          return {
            valid: false,
            environment: env,
            expectedDatabase,
            actualDatabase: first.databaseName,
            isProductionDatabase: first.databaseName === "angkon",
                  sanitizedHost: first.host,
            uri: "",
            error: err,
          };
        }
      }
    }
  }

  const rawUri =
    explicitUri ||
    process.env.DATABASE_URL?.trim() ||
    process.env.MONGODB_URI?.trim() ||
    process.env.MONGODB_URL?.trim() ||
    "";

  if (!rawUri) {
    return {
      valid: false,
      environment: env,
      expectedDatabase,
      actualDatabase: "",
      isProductionDatabase: false,
      sanitizedHost: "",
      uri: "",
      error: `Missing database configuration. Define DATABASE_URL for environment "${env}".`,
    };
  }

  let parsed: ParsedMongoUri;
  try {
    parsed = parseMongoUri(rawUri);
  } catch (err: unknown) {
    return {
      valid: false,
      environment: env,
      expectedDatabase,
      actualDatabase: "",
      isProductionDatabase: false,
      sanitizedHost: "",
      uri: "",
      error: (err as Error).message,
    };
  }

  const actualDatabase = parsed.databaseName;
  const isProductionDatabase = actualDatabase === "angkon";

  return {
    valid: true,
    environment: env,
    expectedDatabase,
    actualDatabase,
    isProductionDatabase,
    sanitizedHost: `${parsed.host}/${actualDatabase}`,
    uri: rawUri,
  };
}

/**
 * A safe, credential-free snapshot of the runtime environment.
 *
 * This is the single source of truth for any UI that shows an environment
 * badge. It resolves the environment with `getAppEnvironment()` (the same
 * resolver used by database validation and the Meta CAPI dispatcher)
 * and reports the database the process is actually connected to.
 */
export interface RuntimeEnvironmentInfo {
  environment: AppEnvironment;
  expectedDatabase: string;
  actualDatabase: string;
  isProductionDatabase: boolean;
  sanitizedHost: string;
  isolationValid: boolean;
  /** True when the process is a development server (`next dev`). */
  isDevServer: boolean;
  isVercel: boolean;
}

export function getRuntimeEnvironmentInfo(): RuntimeEnvironmentInfo {
  const environment = getAppEnvironment();
  // True under `next dev`; lets the UI flag a dev server using live data.
  const isDevServer = process.env.NODE_ENV !== "production";
  const isVercel = Boolean(process.env.VERCEL);

  try {
    const validation = validateDatabaseConnection();
    return {
      environment: validation.environment,
      expectedDatabase: validation.expectedDatabase,
      actualDatabase: validation.actualDatabase || "unknown",
      isProductionDatabase: Boolean(validation.isProductionDatabase),
      sanitizedHost: validation.sanitizedHost || "unknown",
      isolationValid: validation.valid,
      isDevServer,
      isVercel,
    };
  } catch {
    return {
      environment,
      expectedDatabase: ENVIRONMENT_DATABASE_MAP[environment],
      actualDatabase: "unknown",
      isProductionDatabase: false,
      sanitizedHost: "unknown",
      isolationValid: false,
      isDevServer,
      isVercel,
    };
  }
}
