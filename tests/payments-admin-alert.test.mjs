import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("admin alert: outbox supports a deduplicated payment_review_admin notification", () => {
  const model = read("src/models/EmailDelivery.ts");
  assert.ok(model.includes('"payment_review_admin"'), "notification type exists");

  const outbox = read("src/server/email/email-outbox.service.ts");
  assert.ok(outbox.includes('case "payment_review_admin"'), "render case exists");
  assert.ok(outbox.includes("export async function dispatchPaymentReviewAdminAlert"), "dispatch helper exists");
  assert.ok(outbox.includes("payment_review_admin:${attemptScope}:${reason}"), "dedup per attempt+reason");
});

test("admin alert: late success on closed order/attempt and reconciliation escalation notify admins", () => {
  const finalize = read("src/server/payments/services/finalize-payment.ts");
  assert.ok(finalize.includes('dispatchPaymentReviewAdminAlert('), "finalize dispatches review alerts");
  assert.ok(finalize.includes('"paid_on_terminal_attempt"'), "terminal-attempt alert");
  assert.ok(finalize.includes('"paid_on_closed_order"'), "closed-order alert");

  const reconcile = read("src/server/payments/services/reconcile-payment.ts");
  assert.ok(reconcile.includes('"reconciliation_escalated"'), "escalation alert");
});

test("admin alert: nav badge backed by an authorized review-count endpoint", () => {
  const route = read("src/app/api/admin/payments/review-count/route.ts");
  assert.ok(route.includes("requireAdminSessionCore"), "endpoint is admin-guarded");
  assert.ok(route.includes('reconciliationStatus: "manual_review"'), "counts manual review");

  const badge = read("src/components/admin/payment-review-badge.tsx");
  assert.ok(badge.includes("/api/admin/payments/review-count"), "badge polls the endpoint");

  const layout = read("src/app/admin/layout.tsx");
  assert.ok(layout.includes("<PaymentReviewBadge />"), "badge rendered in admin nav");
});

test("grace: config, templates and job wiring expose PAYMENT_ORDER_GRACE_MINUTES", () => {
  const schema = read("src/server/env/env-schema.ts");
  assert.ok(schema.includes("PAYMENT_ORDER_GRACE_MINUTES"), "env schema validates the grace key");

  const config = read("src/server/env/config.ts");
  assert.ok(config.includes("orderGraceMinutes"), "typed config exposes grace");

  const constants = read("src/server/payments/constants.ts");
  assert.ok(constants.includes("ORDER_GRACE_MINUTES"), "payment constants expose grace");

  for (const template of [".env.example", "deploy/production.env.example"]) {
    assert.ok(read(template).includes("PAYMENT_ORDER_GRACE_MINUTES=60"), `${template} documents default 60`);
  }

  const suite = read("src/server/payments/reconciliation/run-reconciliation.ts");
  assert.ok(suite.includes("runCancelUnpaidOrdersJob"), "grace job runs in the shared suite");

  const status = read("src/app/api/payments/[attemptId]/status/route.ts");
  assert.ok(status.includes("maybeRunOpportunistic"), "status polling enforces grace opportunistically");
});
