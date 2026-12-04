/**
 * The production index plan (audit C-1). Production runs with autoIndex off,
 * so the unique and TTL indexes the code depends on must come from the
 * migration, which builds its plan from the Mongoose schemas. No database.
 */
import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ALL_MODELS } from "../../src/server/db/all-models.ts";
import { indexState, planIndexes, type PlannedIndex } from "../../src/server/db/index-plan.ts";

const plan = planIndexes(ALL_MODELS);

function find(collection: string, keys: Record<string, number | string>): PlannedIndex | undefined {
  return plan.find(
    (p) => p.collection === collection && JSON.stringify(p.keys) === JSON.stringify(keys)
  );
}

describe("index plan from the models", () => {
  test("every model file in src/models is in ALL_MODELS", () => {
    const files = fs.readdirSync(path.resolve("src/models")).filter((f) => f.endsWith(".ts"));
    const names = new Set(ALL_MODELS.map((m) => m.modelName));
    for (const file of files) {
      const source = fs.readFileSync(path.resolve("src/models", file), "utf8");
      for (const m of source.matchAll(/mongoose\.model(?:<[^>]*>)?\(\s*"([A-Za-z]+)"/g)) {
        assert.ok(names.has(m[1]), `${m[1]} (${file}) is missing from ALL_MODELS`);
      }
    }
  });

  for (const [collection, keys, unique] of [
    ["users", { email: 1 }, true],
    ["paymentwebhookinboxes", { eventFingerprint: 1 }, true],
    ["payments", { validationId: 1 }, true],
    ["settings", { tenantId: 1, key: 1 }, true],
  ] as const) {
    test(`plans the unique index ${collection} ${JSON.stringify(keys)}`, () => {
      const idx = find(collection, keys as Record<string, number>);
      assert.ok(idx, `no index planned for ${collection} ${JSON.stringify(keys)}`);
      assert.equal(Boolean(idx!.options.unique), unique);
    });
  }

  test("plans the unique email outbox dedupe key", () => {
    const idx = plan.find(
      (p) => p.collection === "emaildeliveries" && "deduplicationKey" in p.keys && p.options.unique
    );
    assert.ok(idx);
  });

  test("plans the unique Meta event ledger key", () => {
    const idx = plan.find(
      (p) => p.collection === "metaeventlogs" && "eventId" in p.keys && p.options.unique
    );
    assert.ok(idx);
  });

  test("plans the unique refund keys", () => {
    assert.ok(plan.find((p) => p.collection === "paymentrefunds" && "refundId" in p.keys && p.options.unique));
    assert.ok(plan.find((p) => p.collection === "paymentrefunds" && "idempotencyKey" in p.keys && p.options.unique));
  });

  test("plans TTL indexes for courier logs and Meta event logs", () => {
    for (const collection of ["courierlogs", "metaeventlogs"]) {
      assert.ok(
        plan.find((p) => p.collection === collection && p.options.expireAfterSeconds !== undefined),
        `${collection} has no TTL index planned`
      );
    }
  });

  test("lists each index once even when two models share a collection", () => {
    const ids = plan.map((p) => `${p.collection}|${JSON.stringify(p.keys)}|${JSON.stringify(p.options)}`);
    assert.equal(new Set(ids).size, ids.length);
  });
});

describe("comparing the plan with the database", () => {
  const planned: PlannedIndex = {
    collection: "users",
    model: "User",
    keys: { email: 1 },
    options: { unique: true },
  };

  test("missing when no index has the keys", () => {
    assert.equal(indexState(planned, [{ name: "_id_", key: { _id: 1 } }]), "missing");
  });

  test("present when the keys and uniqueness match, whatever the name", () => {
    assert.equal(indexState(planned, [{ name: "custom", key: { email: 1 }, unique: true }]), "present");
  });

  test("differs when the keys exist without the planned uniqueness", () => {
    assert.equal(indexState(planned, [{ name: "email_1", key: { email: 1 } }]), "differs");
  });

  test("key order matters for compound indexes", () => {
    const compound: PlannedIndex = { ...planned, keys: { tenantId: 1, key: 1 } };
    assert.equal(indexState(compound, [{ name: "x", key: { key: 1, tenantId: 1 }, unique: true }]), "missing");
  });
});
