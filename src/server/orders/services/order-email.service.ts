import { EmailDelivery } from "@/models/EmailDelivery";
import { AdminAuditLog } from "@/models/AdminAuditLog";
import { retryEmailDeliveryById } from "@/server/email/email-outbox.service";

/** Email deliveries (invoice, status updates) recorded for one order, newest first. */
export async function listOrderEmailDeliveries(orderNumber: string) {
  return EmailDelivery.find({ orderNumber })
    .select(
      "deduplicationKey notificationType recipient subject hasPdfAttachment status attemptCount maxAttempts nextAttemptAt providerMessageId providerAcceptedAt deliveredAt failedAt lastEventType lastError failureCategory createdAt updatedAt"
    )
    .sort({ createdAt: -1 })
    .lean();
}

/** Retries one email delivery for an order and records the attempt in the audit log. */
export async function retryOrderEmailDelivery(orderNumber: string, deliveryId: string, actor: string) {
  const result = await retryEmailDeliveryById(deliveryId);

  await AdminAuditLog.create({
    actor,
    action: "order.email.retry",
    targetType: "order",
    targetId: orderNumber,
    after: { deliveryId, ok: result.ok, status: result.status, error: result.error || null },
  }).catch(() => {});

  return result;
}
