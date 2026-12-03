/**
 * Server-only environment guards & isolation engine.
 *
 * Production must fail closed when a signing/encryption secret is missing.
 * Development and tests get a deterministic local fallback so the app, the
 * test suite and `next build` work without production secrets.
 */

import {
  getAppEnvironment,
  isProductionEnvironment,
  isDevelopmentEnvironment,
  isPreviewEnvironment,
  isTestEnvironment,
  type AppEnvironment,
} from "../server/env/app-environment";
import { getServerConfig, resolveJwtSecret } from "../server/env/config";

export {
  getAppEnvironment,
  isProductionEnvironment,
  isDevelopmentEnvironment,
  isPreviewEnvironment,
  isTestEnvironment,
  type AppEnvironment,
};

export function isProduction(): boolean {
  return isProductionEnvironment();
}

export function hasJwtSecret(): boolean {
  return getServerConfig().security.hasJwtSecret;
}

/** JWT signing secret. Throws in production when unset. */
export function getJwtSecret(): string {
  return resolveJwtSecret();
}

/** Cron authorization secret, or null when neither CRON_SECRET nor JWT_SECRET exists. */
export function getCronSecret(): string | null {
  return getServerConfig().security.cronSecret;
}

/** Master secret for Meta token encryption, or null when unset. */
export function getMasterEncryptionSecret(): string | null {
  return getServerConfig().security.encryptionSecret;
}
