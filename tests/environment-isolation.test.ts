import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

/**
 * ANGKON — Environment Isolation & Safety Containment Unit Tests
 *
 * Verifies strict environment isolation across:
 * 1. Environment resolution & mapping rules
 * 2. MongoDB connection gating & cross-environment rejection
 * 3. Payment gateway safety & Sandbox containment in Production
 * 4. Courier mock-mode enforcement in non-production
 * 5. Side-effect containment (Resend emails, Cloudinary, Meta CAPI)
 */

/** Restores an env var, deleting it when it was originally unset (assigning undefined stores the string "undefined"). */
function restoreEnv(key: string, value: string | undefined) {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

const appEnvModule = fs.readFileSync("src/server/env/app-environment.ts", "utf8");
const mongodbModule = fs.readFileSync("src/server/db/mongodb.ts", "utf8");
const sslcommerzModule = fs.readFileSync(
  fs.existsSync("src/server/payments/config/sslcommerz.ts")
    ? "src/server/payments/config/sslcommerz.ts"
    : "src/server/sslcommerz.ts",
  "utf8"
);
const courierModeModule = fs.readFileSync((fs.existsSync("src/server/courier/core/courier-mode.ts") ? "src/server/courier/core/courier-mode.ts" : "src/server/courier/courier-mode.ts"), "utf8");
const initiatePaymentService = fs.readFileSync("src/server/payments/services/initiate-payment.ts", "utf8");
const verifyPaymentService = fs.readFileSync("src/server/payments/services/verify-payment.ts", "utf8");
const emailModule = fs.readFileSync("src/server/integrations/resend.ts", "utf8");
const cloudinaryModule = fs.readFileSync("src/server/integrations/cloudinary.ts", "utf8");
const metaCapiModule = fs.readFileSync(
  fs.existsSync("src/server/meta/capi/meta-capi.ts")
    ? "src/server/meta/capi/meta-capi.ts"
    : "src/server/meta-capi.ts",
  "utf8"
);

test("environment: NODE_ENV is the only switch, and recommended database names", async () => {
  const {
    ENVIRONMENT_DATABASE_MAP,
    parseMongoUri,
    validateDatabaseConnection,
  } = await import("../src/server/env/app-environment.ts");

  assert.equal(ENVIRONMENT_DATABASE_MAP.production, "angkon");
  assert.equal(ENVIRONMENT_DATABASE_MAP.development, "angkon_dev");
  assert.equal("preview" in ENVIRONMENT_DATABASE_MAP, false);
  assert.equal(ENVIRONMENT_DATABASE_MAP.test, "angkon_test");

  // Valid URI parsing
  const parsed = parseMongoUri("mongodb+srv://user:pass@cluster0.sdaudkh.mongodb.net/angkon_dev?retryWrites=true");
  assert.equal(parsed.databaseName, "angkon_dev");
  assert.equal(parsed.host, "cluster0.sdaudkh.mongodb.net");
  assert.equal(parsed.sanitizedUri.includes("pass"), false);
});

test("environment: resolveAppEnvironment maps NODE_ENV and ignores APP_ENVIRONMENT / VERCEL_ENV", async () => {
  const { resolveAppEnvironment, getAppEnvironment } = await import("../src/server/env/app-environment.ts");

  assert.equal(resolveAppEnvironment("production"), "production");
  assert.equal(resolveAppEnvironment(" Production "), "production");
  assert.equal(resolveAppEnvironment("test"), "test");
  assert.equal(resolveAppEnvironment("development"), "development");
  assert.equal(resolveAppEnvironment(undefined), "development");
  assert.equal(resolveAppEnvironment("staging"), "development");

  const saved = {
    NODE_ENV: process.env.NODE_ENV,
    APP_ENVIRONMENT: process.env.APP_ENVIRONMENT,
    VERCEL_ENV: process.env.VERCEL_ENV,
  };
  try {
    (process.env as Record<string, string>).NODE_ENV = "development";
    process.env.APP_ENVIRONMENT = "production";
    process.env.VERCEL_ENV = "production";
    assert.equal(getAppEnvironment(), "development", "only NODE_ENV decides the environment");
  } finally {
    restoreEnv("NODE_ENV", saved.NODE_ENV);
    restoreEnv("APP_ENVIRONMENT", saved.APP_ENVIRONMENT);
    restoreEnv("VERCEL_ENV", saved.VERCEL_ENV);
  }
});

test("environment isolation: configured DATABASE_URL is used directly across environments (ShaplaTrade single-DB style)", async () => {
  const { validateDatabaseConnection } = await import("../src/server/env/app-environment.ts");

  const prodUri = "mongodb+srv://user:secret@cluster0.sdaudkh.mongodb.net/angkon?retryWrites=true";
  const devUri = "mongodb+srv://user:secret@cluster0.sdaudkh.mongodb.net/angkon_dev?retryWrites=true";
  const customUri = "mongodb+srv://user:secret@cluster0.sdaudkh.mongodb.net/angkon_v2_custom?retryWrites=true";

  for (const env of ["development", "test", "production"] as const) {
    const prodRes = validateDatabaseConnection(prodUri, env);
    assert.equal(prodRes.valid, true);
    assert.equal(prodRes.actualDatabase, "angkon");
    assert.equal(prodRes.isProductionDatabase, true);
    assert.equal((prodRes.sanitizedHost || "").includes("secret"), false, "Credentials must never leak");

    const devRes = validateDatabaseConnection(devUri, env);
    assert.equal(devRes.valid, true);
    assert.equal(devRes.actualDatabase, "angkon_dev");
    assert.equal(devRes.isProductionDatabase, false);
  }

  const customRes = validateDatabaseConnection(customUri, "production");
  assert.equal(customRes.valid, true);
  assert.equal(customRes.actualDatabase, "angkon_v2_custom");
});

test("environment isolation: conflicting connection variables are rejected", async () => {
  const { validateDatabaseConnection } = await import("../src/server/env/app-environment.ts");

  const origUrl = process.env.DATABASE_URL;
  const origMongo = process.env.MONGODB_URI;

  try {
    process.env.DATABASE_URL = "mongodb+srv://user:pass@cluster0.sdaudkh.mongodb.net/angkon_dev";
    process.env.MONGODB_URI = "mongodb+srv://user:pass@cluster0.sdaudkh.mongodb.net/angkon_test";

    const res = validateDatabaseConnection(undefined, "development");
    assert.equal(res.valid, false);
    assert.match(res.error || "", /Conflicting database connection strings/);
  } finally {
    restoreEnv("DATABASE_URL", origUrl);
    restoreEnv("MONGODB_URI", origMongo);
  }
});

test("environment isolation: a malformed secondary connection variable returns a clean error", async () => {
  const { validateDatabaseConnection } = await import("../src/server/env/app-environment.ts");

  const origUrl = process.env.DATABASE_URL;
  const origMongo = process.env.MONGODB_URI;

  try {
    process.env.DATABASE_URL = "mongodb+srv://user:secret@cluster0.sdaudkh.mongodb.net/angkon_dev";
    process.env.MONGODB_URI = "not-a-mongodb-uri";

    const res = validateDatabaseConnection(undefined, "development");
    assert.equal(res.valid, false);
    assert.equal(res.uri, "");
    assert.match(res.error || "", /Invalid database connection variable/);
    assert.equal((res.error || "").includes("secret"), false, "Credentials must never leak in errors");
  } finally {
    restoreEnv("DATABASE_URL", origUrl);
    restoreEnv("MONGODB_URI", origMongo);
  }
});

test("mongodb connection: the active database is logged once per new connection, not per call", () => {
  const connectFn = mongodbModule.slice(mongodbModule.indexOf("export async function connectToDatabase"));
  const cacheCheck = connectFn.indexOf("cached.conn.connection.readyState === 1");
  const logLine = connectFn.indexOf("console.info(`[db]");
  assert.ok(cacheCheck > -1 && logLine > -1);
  assert.ok(logLine > cacheCheck, "The [db] log must run only after the cached-connection early return");
});

test("mongodb connection guard: connectToDatabase enforces isolation validation", () => {
  assert.ok(mongodbModule.includes("validateDatabaseConnection"));
  assert.ok(mongodbModule.includes("isolation.valid"));
  assert.ok(mongodbModule.includes("throw new Error(isolation.error)"));
});

test("sslcommerz live readiness: sandbox credentials rejected in production", async () => {
  const { isSslcommerzLiveReady, isOnlinePaymentAvailableForEnvironment } = await import(
    "../src/server/payments/config/sslcommerz.ts"
  );

  // Mock sandbox credentials
  const sandboxCreds = {
    storeId: "testbox_12345",
    storePassword: "dummy_password",
    mode: "sandbox",
  };
  assert.equal(isSslcommerzLiveReady(sandboxCreds), false);

  // When live flag is set but store ID starts with testbox
  const fakeLiveCreds = {
    storeId: "testbox_12345",
    storePassword: "dummy_password",
    mode: "live",
  };
  assert.equal(isSslcommerzLiveReady(fakeLiveCreds), false);

  // Valid dedicated live credentials
  const liveCreds = {
    storeId: "angkon_live_store",
    storePassword: "live_secret_password",
    mode: "live",
  };
  assert.equal(isSslcommerzLiveReady(liveCreds), true);

  // Available in dev, blocked in prod
  assert.equal(isOnlinePaymentAvailableForEnvironment("development", sandboxCreds), true);
  assert.equal(isOnlinePaymentAvailableForEnvironment("production", sandboxCreds), false);
  assert.equal(isOnlinePaymentAvailableForEnvironment("production", liveCreds), true);
});

test("sslcommerz payment initiation: production blocks sandbox payment attempts", () => {
  assert.ok(initiatePaymentService.includes("isSslcommerzLiveReady"));
  assert.ok(initiatePaymentService.includes("SANDBOX_NOT_ALLOWED_IN_PRODUCTION"));
  assert.ok(verifyPaymentService.includes("sandbox_rejected_in_production"));
});

test("courier safety: non-production forces mock mode and disables live bookings", async () => {
  const { getCourierModeConfig, isLocalTestOrder } = await import(
    "../src/server/courier/core/courier-mode.ts"
  );

  // Non-production must force mock
  const devCourier = getCourierModeConfig();
  assert.equal(devCourier.mode, "mock");
  assert.equal(devCourier.liveBookingEnabled, false);
  assert.ok(devCourier.reason?.includes("Mock courier mode strictly enforced"));

  // Local test order detection works
  assert.equal(isLocalTestOrder("ANG-TEST-12345"), true);
  assert.equal(isLocalTestOrder("ANG-887618-237", { phone: "01700000000" }), true);
});

const configModule = fs.readFileSync("src/server/env/config.ts", "utf8");
const metaDispatcherModule = fs.existsSync("src/server/meta/capi/event-dispatcher.ts")
  ? fs.readFileSync("src/server/meta/capi/event-dispatcher.ts", "utf8")
  : metaCapiModule;

test("external side-effects: emails suppressed in non-production", () => {
  assert.ok(emailModule.includes("appEnv !== \"production\""));
  assert.ok(!configModule.includes("ENABLE_REAL_EMAIL"), "no switch can send real email outside production");
  assert.ok(emailModule.includes("Non-production email delivery suppressed"));
});

test("external side-effects: Cloudinary deletions blocked in non-production", () => {
  assert.ok(cloudinaryModule.includes("appEnv !== \"production\""));
  assert.ok(!configModule.includes("ALLOW_PROD_CLOUDINARY_MUTATIONS"), "no switch can delete real images outside production");
  assert.ok(cloudinaryModule.includes("safely mocked"));
});

test("external side-effects: Meta CAPI events protected without test code", () => {
  assert.ok(metaDispatcherModule.includes("appEnv !== \"production\""));
  assert.ok(metaDispatcherModule.includes("testCode"));
  assert.ok(metaDispatcherModule.includes('if (appEnv !== "production" && !testCode) {'));
  assert.ok(!configModule.includes("ENABLE_PRODUCTION_META_EVENTS"), "no switch can send live events outside production");
});
