/**
 * Ensure every index declared in src/models exists (audit C-1).
 *
 * Production connects with `autoIndex: false`, so schema indexes are never
 * built by the app. This script builds the plan from the Mongoose schemas
 * (src/server/db/index-plan.ts) and compares it with the database named by
 * DATABASE_URL.
 *
 *   npx tsx scripts/migrations/2026-12-04-ensure-model-indexes.ts           # read-only report
 *   npx tsx scripts/migrations/2026-12-04-ensure-model-indexes.ts --apply   # create missing indexes
 *
 * The default run only reads (listIndexes). `--apply` creates indexes that are
 * missing; it never drops or changes an existing index and never writes
 * application documents. An index reported as "differs" (same keys, other
 * options, for example not unique) must be fixed by hand. A unique index fails
 * to build while duplicate values exist: the error names the collection, and
 * the duplicates must be resolved first.
 *
 * Run it on staging first, then production, as a release step.
 */
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";
import { ALL_MODELS } from "../../src/server/db/all-models";
import { indexState, planIndexes, type ExistingIndex } from "../../src/server/db/index-plan";

function loadEnv() {
  for (const file of [".env.local", ".env"]) {
    const full = path.resolve(process.cwd(), file);
    if (!fs.existsSync(full)) continue;
    for (const line of fs.readFileSync(full, "utf8").split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!match) continue;
      const [, key, raw] = match;
      if (process.env[key]) continue;
      process.env[key] = raw.replace(/^["']|["']$/g, "").trim();
    }
  }
}

async function main() {
  loadEnv();
  const uri = process.env.DATABASE_URL || process.env.MONGODB_URI || process.env.MONGODB_URL;
  if (!uri) {
    console.error("DATABASE_URL is required.");
    process.exit(1);
  }
  const apply = process.argv.includes("--apply");

  const conn = await mongoose
    .createConnection(uri, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 30_000 })
    .asPromise();
  const db = conn.db;
  if (!db) throw new Error("No database handle.");
  // Never print the URI: only the database name.
  console.log(`Database: ${db.databaseName}  Mode: ${apply ? "APPLY (create missing)" : "report only"}\n`);

  const plan = planIndexes(ALL_MODELS);
  const existingByCollection = new Map<string, ExistingIndex[]>();
  let missing = 0;
  let differs = 0;
  let created = 0;
  let failed = 0;

  try {
    for (const planned of plan) {
      if (!existingByCollection.has(planned.collection)) {
        let existing: ExistingIndex[] = [];
        try {
          existing = (await db.collection(planned.collection).listIndexes().toArray()) as ExistingIndex[];
        } catch {
          existing = []; // collection does not exist yet
        }
        existingByCollection.set(planned.collection, existing);
      }
      const state = indexState(planned, existingByCollection.get(planned.collection)!);
      const label = `${planned.collection} ${JSON.stringify(planned.keys)} ${JSON.stringify(planned.options)}`;

      if (state === "present") continue;
      if (state === "differs") {
        differs += 1;
        console.log(`! differs  ${label}  (same keys, other options: fix by hand)`);
        continue;
      }

      missing += 1;
      if (!apply) {
        console.log(`- missing  ${label}`);
        continue;
      }
      try {
        const name = await db
          .collection(planned.collection)
          .createIndex(planned.keys as Record<string, 1 | -1 | "text" | "2dsphere">, planned.options);
        created += 1;
        console.log(`+ created  ${planned.collection}: ${name}`);
      } catch (error) {
        failed += 1;
        console.error(`x failed   ${label}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    console.log(
      `\n${plan.length} planned, ${plan.length - missing - differs} present, ${missing} missing, ${differs} differ` +
        (apply ? `, ${created} created, ${failed} failed.` : ". Run with --apply to create the missing ones.")
    );
  } finally {
    await conn.close();
  }

  if (failed > 0 || differs > 0 || (!apply && missing > 0)) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
