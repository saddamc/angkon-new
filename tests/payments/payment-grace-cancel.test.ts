/**
 * Grace-period auto-cancel: an unpaid online order is retained while its grace
 * window runs, then cancelled exactly once (stock released) — never for COD,
 * paid, or while a newer attempt is still live.
 */
import test, { describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { CancelUnpaidOrdersService } from "../../src/server/payments/services/cancel-unpaid-orders.ts";
import { Order } from "../../src/models/Order.ts";
import { AdminAuditLog } from "../../src/models/AdminAuditLog.ts";
import { PaymentAttemptRepository } from "../../src/server/payments/repositories/payment-attempt.repository.ts";
import { OrderPaymentRepository } from "../../src/server/payments/repositories/order-payment.repository.ts";
import { PaymentEventRepository } from "../../src/server/payments/repositories/payment-event.repository.ts";
import { useFakeConnection } from "../services/helpers/fake-db.ts";

const ORDER_NUMBER = "ANG-261211-0001";
const OLD = new Date(Date.now() - 3 * 60 * 60 * 1000);
const RECENT = new Date();

type Mockable = { mock: { method: Function } };

function attempt(extra: Record<string, unknown> = {}) {
  return {
    _id: "65a1b2c3d4e5f60718293a4c",
    orderNumber: ORDER_NUMBER,
    tranId: `${ORDER_NUMBER}-P1`,
    status: "expired",
    updatedAt: OLD,
    ...extra,
  } as any;
}

function order(extra: Record<string, unknown> = {}) {
  return {
    _id: "65a1b2c3d4e5f60718293a4b",
    orderNumber: ORDER_NUMBER,
    paymentMethod: "sslcommerz",
    paymentStatus: "pending",
    orderStatus: "pending",
    total: 1500,
    ...extra,
  } as any;
}

function stub(t: Mockable, opts: { attempts: any[]; order: any; latest?: any }) {
  const state = { ...opts.order };
  // The job scans open unpaid online orders; mimic the Mongo filter.
  t.mock.method(Order, "find", ((query: any) => {
    const open =
      state.paymentMethod !== query?.paymentMethod?.$ne &&
      (query?.orderStatus?.$in || []).includes(state.orderStatus) &&
      !(query?.paymentStatus?.$nin || []).includes(state.paymentStatus);
    return { sort: () => ({ limit: async () => (open ? [state] : []) }) };
  }) as never);
  t.mock.method(Order, "findOne", (async () => state) as never);
  t.mock.method(PaymentAttemptRepository, "findLatestByOrderNumber", (async () => opts.latest ?? opts.attempts[0]) as never);
  const mark = t.mock.method(OrderPaymentRepository, "markOrderPaymentFailed", (async (args: any) => {
    state.orderStatus = args.status === "cancelled" ? "cancelled" : "failed";
    state.paymentStatus = args.status;
  }) as never);
  const events = t.mock.method(PaymentEventRepository, "recordEvent", (async () => undefined) as never);
  const audit = t.mock.method(AdminAuditLog, "create", (async () => ({})) as never);
  return { mark, events, audit, state };
}

describe("grace-period auto-cancel", () => {
  let restoreConnection: () => void;
  beforeEach(() => {
    restoreConnection = useFakeConnection();
  });
  afterEach(() => restoreConnection());

  test("cancels an unpaid online order once its grace elapses", async (t) => {
    const s = stub(t, { attempts: [attempt()], order: order() });
    const result = await CancelUnpaidOrdersService.cancelStaleUnpaidOrders(10);
    assert.equal(result.cancelledCount, 1);
    assert.equal(s.mark.mock.callCount(), 1);
    assert.equal(s.mark.mock.calls[0].arguments[0].status, "cancelled");
    assert.equal(s.audit.mock.callCount(), 1);
    assert.equal(s.state.orderStatus, "cancelled");
  });

  test("never cancels a paid order", async (t) => {
    const s = stub(t, { attempts: [attempt()], order: order({ paymentStatus: "paid", orderStatus: "confirmed" }) });
    const result = await CancelUnpaidOrdersService.cancelStaleUnpaidOrders(10);
    assert.equal(result.cancelledCount, 0);
    assert.equal(s.mark.mock.callCount(), 0);
  });

  test("never cancels COD orders", async (t) => {
    const s = stub(t, { attempts: [attempt()], order: order({ paymentMethod: "cod" }) });
    const result = await CancelUnpaidOrdersService.cancelStaleUnpaidOrders(10);
    assert.equal(result.cancelledCount, 0);
    assert.equal(s.mark.mock.callCount(), 0);
  });

  test("does not cancel while a newer attempt is still live", async (t) => {
    const s = stub(t, {
      attempts: [attempt()],
      order: order(),
      latest: attempt({ _id: "65a1b2c3d4e5f60718293a4d", status: "pending", updatedAt: RECENT }),
    });
    const result = await CancelUnpaidOrdersService.cancelStaleUnpaidOrders(10);
    assert.equal(result.cancelledCount, 0);
    assert.equal(s.mark.mock.callCount(), 0);
  });

  test("retains the order while inside the grace window", async (t) => {
    const s = stub(t, { attempts: [attempt({ updatedAt: RECENT })], order: order() });
    const result = await CancelUnpaidOrdersService.cancelStaleUnpaidOrders(10);
    assert.equal(result.cancelledCount, 0);
    assert.equal(s.mark.mock.callCount(), 0);
  });
  test("reaches new orders no matter how many old attempts exist (scans open orders)", async (t) => {
    const s = stub(t, { attempts: [attempt()], order: order() });
    const result = await CancelUnpaidOrdersService.cancelStaleUnpaidOrders(10);
    assert.equal(result.cancelledCount, 1);
    assert.equal(s.mark.mock.calls[0].arguments[0].holdForGrace, undefined, "final cancel releases stock");
  });

  test("cancels a failed-payment order that was held open for the grace period", async (t) => {
    const s = stub(t, {
      attempts: [attempt({ status: "failed" })],
      order: order({ paymentStatus: "failed", orderStatus: "pending" }),
    });
    const result = await CancelUnpaidOrdersService.cancelStaleUnpaidOrders(10);
    assert.equal(result.cancelledCount, 1);
    assert.equal(s.state.orderStatus, "cancelled");
  });

  test("skips orders with no payment attempt", async (t) => {
    const s = stub(t, { attempts: [], order: order(), latest: null });
    const result = await CancelUnpaidOrdersService.cancelStaleUnpaidOrders(10);
    assert.equal(result.cancelledCount, 0);
    assert.equal(s.mark.mock.callCount(), 0);
  });
});
