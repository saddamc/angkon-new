/**
 * Retried Meta CAPI events carry only real visitor data (audit M-5).
 *
 * The retry queue used to fill a missing IP and user agent with a fixed
 * address ("103.145.132.55") and a fixed Chrome user agent, which attributes
 * events to a visitor who does not exist. Now the real IP, user agent, fbp
 * and fbc are stored on the ledger entry when the event is first queued, the
 * order's checkout context fills gaps, and nothing is invented.
 *
 * Nothing contacts a database or Meta.
 */
import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { MetaEventLog } from "../../src/models/MetaEventLog.ts";
import { queueMetaEventInLedger, resolveQueuedUserData } from "../../src/server/meta/capi/queue.ts";
import { useFakeConnection } from "./helpers/fake-db.ts";

const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148";

describe("resolveQueuedUserData", () => {
  test("uses the visitor data stored on the ledger entry", () => {
    const data = resolveQueuedUserData(
      { clientContext: { clientIp: "203.0.113.9", clientUserAgent: UA, fbp: "fb.1.1.1", fbc: "" } },
      null
    );
    assert.deepEqual(data, { clientIp: "203.0.113.9", clientUserAgent: UA, fbp: "fb.1.1.1" });
  });

  test("adds the customer and falls back to the order's checkout context", () => {
    const data = resolveQueuedUserData(
      { clientContext: {} },
      {
        customer: { email: "a@b.c", phone: "01712345678", fullName: "Rahim", city: "Dhaka", district: "Dhaka", postalCode: "1205" },
        visitorContext: { clientIp: "198.51.100.4", clientUserAgent: UA, fbp: "", fbc: "fb.1.2.abc" },
      }
    );
    assert.equal(data?.email, "a@b.c");
    assert.equal(data?.clientIp, "198.51.100.4");
    assert.equal(data?.clientUserAgent, UA);
    assert.equal(data?.fbc, "fb.1.2.abc");
    assert.equal("fbp" in (data ?? {}), false, "empty values are left out");
  });

  test("with no real data nothing is invented", () => {
    assert.equal(resolveQueuedUserData({}, null), undefined);
    const onlyCustomer = resolveQueuedUserData({}, { customer: { email: "a@b.c", phone: "017", fullName: "R" } });
    assert.equal(onlyCustomer?.clientIp, undefined);
    assert.equal(onlyCustomer?.clientUserAgent, undefined);
  });

  test("the queue no longer contains a made-up IP or user agent", () => {
    const source = fs.readFileSync("src/server/meta/capi/queue.ts", "utf8");
    assert.equal(source.includes("103.145.132.55"), false);
    assert.equal(source.includes("Chrome/120.0.0.0"), false);
  });
});

describe("queueMetaEventInLedger", () => {
  test("stores the real visitor data, and no customer details, on the ledger entry", async (t) => {
    const restore = useFakeConnection();
    t.after(restore);
    const upsert = t.mock.method(MetaEventLog, "findOneAndUpdate", (() => Promise.resolve({ _id: "x" })) as never);
    await queueMetaEventInLedger({
      eventName: "Purchase",
      eventId: "evt-1",
      eventTime: 1_700_000_000,
      userData: { clientIp: " 203.0.113.9 ", clientUserAgent: UA, fbp: "fb.1.1.1", email: "a@b.c", phone: "017" },
      customData: { order_id: "ANG-1", value: 100, currency: "BDT" },
    } as any);
    const update = upsert.mock.calls[0].arguments[1] as { $setOnInsert: Record<string, any> };
    assert.deepEqual(update.$setOnInsert.clientContext, { clientIp: "203.0.113.9", clientUserAgent: UA, fbp: "fb.1.1.1" });
    assert.equal(JSON.stringify(update).includes("a@b.c"), false);
  });
});
