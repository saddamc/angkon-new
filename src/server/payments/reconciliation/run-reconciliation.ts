import { runReconcilePendingPaymentsJob } from "../jobs/reconcile-pending-payments";
import { runExpirePaymentAttemptsJob } from "../jobs/expire-payment-attempts";
import { runCancelUnpaidOrdersJob } from "../jobs/cancel-unpaid-orders";
import { runRetryFailedVerificationsJob } from "../jobs/retry-failed-verifications";
import { runSyncProcessingRefundsJob } from "../jobs/sync-processing-refunds";
import { drainEmailDeliveryOutbox } from "@/server/email/email-outbox.service";

export interface PaymentJobSuiteResult {
  reconcile: Awaited<ReturnType<typeof runReconcilePendingPaymentsJob>>;
  expire: Awaited<ReturnType<typeof runExpirePaymentAttemptsJob>>;
  graceCancel: Awaited<ReturnType<typeof runCancelUnpaidOrdersJob>>;
  retry: Awaited<ReturnType<typeof runRetryFailedVerificationsJob>>;
  refundSync: Awaited<ReturnType<typeof runSyncProcessingRefundsJob>>;
  emailOutbox: Awaited<ReturnType<typeof drainEmailDeliveryOutbox>>;
}

/**
 * One entry point for every scheduled payment job, shared by the cron route
 * and the admin "Reconcile now" action so the two can never drift apart.
 */
export async function runAllPaymentJobs(): Promise<PaymentJobSuiteResult> {
  const [reconcile, expire, retry, refundSync, emailOutbox] = await Promise.all([
    runReconcilePendingPaymentsJob(30),
    runExpirePaymentAttemptsJob(50),
    runRetryFailedVerificationsJob(20),
    runSyncProcessingRefundsJob(20),
    drainEmailDeliveryOutbox(20),
  ]);

  // Grace-cancel runs after expiry so freshly expired attempts are considered
  // on the next pass once their grace window elapses.
  const graceCancel = await runCancelUnpaidOrdersJob(50);

  return { reconcile, expire, graceCancel, retry, refundSync, emailOutbox };
}
