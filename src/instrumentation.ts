export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { validateStartupEnv } = await import("@/server/env/env-schema");
    validateStartupEnv();

    const { startMetaQueueWorker } = await import("@/server/jobs/meta-queue-worker");
    startMetaQueueWorker();
  }
}
