import type { Instrumentation } from "next";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { validateStartupEnv } = await import("@/server/env/env-schema");
    validateStartupEnv();

    // Sentry, only when SENTRY_DSN is set. Server errors only; see error-reporter.ts.
    const { initErrorReporting } = await import("@/server/observability/error-reporter");
    initErrorReporting();

    const { startMetaQueueWorker } = await import("@/server/jobs/meta-queue-worker");
    startMetaQueueWorker();
  }
}

/** Uncaught errors in route handlers, Server Components and actions. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportRequestError } = await import("@/server/observability/error-reporter");
  reportRequestError(error, request, context);
};
