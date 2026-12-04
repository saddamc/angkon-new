import type { Model } from "mongoose";

/**
 * Index plan derived from the Mongoose schemas (audit C-1).
 *
 * Production connects with `autoIndex: false`, so the indexes declared in
 * `src/models` are never built by the app. Uniqueness that correctness relies
 * on (users.email, the IPN inbox fingerprint, the email outbox dedupe key, the
 * Meta event ledger, payments.validationId, refunds, settings) and the TTL
 * clean-ups exist only if they are created explicitly. The plan is built from
 * the schemas so it cannot drift from the models; the migration script
 * `scripts/migrations/2026-12-04-ensure-model-indexes.ts` compares it with the
 * database and creates what is missing.
 */

export interface PlannedIndex {
  collection: string;
  /** Model that declares it (two models share the `payments` collection). */
  model: string;
  keys: Record<string, number | string>;
  options: Record<string, unknown>;
}

export interface ExistingIndex {
  name: string;
  key: Record<string, number | string>;
  unique?: boolean;
  sparse?: boolean;
  expireAfterSeconds?: number;
  partialFilterExpression?: unknown;
}

export type IndexState = "present" | "missing" | "differs";

/** Options that change an index's behaviour; others (name, background) are ignored when comparing. */
const BEHAVIOUR_OPTIONS = ["unique", "sparse", "expireAfterSeconds", "partialFilterExpression"] as const;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- models of different document types
export function planIndexes(models: Model<any>[]): PlannedIndex[] {
  const plan: PlannedIndex[] = [];
  const seen = new Set<string>();
  for (const model of models) {
    const collection = model.collection.collectionName;
    for (const [keys, rawOptions] of model.schema.indexes()) {
      const options: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(rawOptions || {})) {
        if (k === "background") continue;
        options[k] = v;
      }
      const id = `${collection}|${JSON.stringify(keys)}|${JSON.stringify(behaviour(options))}`;
      if (seen.has(id)) continue;
      seen.add(id);
      plan.push({ collection, model: model.modelName, keys: keys as PlannedIndex["keys"], options });
    }
  }
  return plan;
}

function behaviour(options: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of BEHAVIOUR_OPTIONS) {
    if (options[k] !== undefined && options[k] !== false) out[k] = options[k];
  }
  return out;
}

const sameKeys = (a: Record<string, unknown>, b: Record<string, unknown>) =>
  JSON.stringify(Object.entries(a)) === JSON.stringify(Object.entries(b));

/**
 * "present" when an index with the same keys and behaviour exists; "differs"
 * when the keys exist with other options (for example not unique: fix by hand,
 * creating it again would fail); "missing" otherwise.
 */
export function indexState(planned: PlannedIndex, existing: ExistingIndex[]): IndexState {
  const sameKeyIndexes = existing.filter((e) => sameKeys(e.key, planned.keys));
  if (sameKeyIndexes.length === 0) return "missing";
  const want = JSON.stringify(behaviour(planned.options));
  return sameKeyIndexes.some(
    (e) => JSON.stringify(behaviour(e as unknown as Record<string, unknown>)) === want
  )
    ? "present"
    : "differs";
}
