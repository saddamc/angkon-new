#!/usr/bin/env tsx
/**
 * One-time repair: product images stored under the removed `ANGKON/WOMEN/ETHNIC_WEAR/...`
 * Cloudinary folder (404) are rewritten to the live `ANGKON/ETHNIC_WEAR/...` folder.
 *
 * Reuses the same normaliser the storefront applies at read time
 * (src/lib/cloudinary/cloudinary-tawakkal-assets.ts), so database and runtime agree.
 *
 * Safety:
 *  - DRY RUN by default: prints what would change, writes nothing.
 *  - --apply writes, but only for images whose NEW url answers HTTP 200 on Cloudinary
 *    (so a bad rewrite can never replace a working image with a broken one).
 *  - Before writing, the original `images` arrays are saved to backups/product-images-<timestamp>.json.
 *  - Touches ONLY the `images` field of products that need a change.
 *
 * Usage (point DATABASE_URL at the database you intend to repair — production is `angkon`):
 *   npx tsx scripts/fix-product-image-paths.ts            # dry run
 *   npx tsx scripts/fix-product-image-paths.ts --apply    # write changes
 */
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { normalizeTawakkalWadaImageReference } from "../src/lib/cloudinary/cloudinary-tawakkal-assets";

dotenv.config();

const uri = process.env.DATABASE_URL || process.env.MONGODB_URI || process.env.MONGODB_URL;
const apply = process.argv.includes("--apply");

type Img = { src?: string; public_id?: string; [k: string]: unknown };

async function urlWorks(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: "HEAD" });
    return res.status === 200;
  } catch {
    return false;
  }
}

async function main() {
  if (!uri) {
    console.error("❌ DATABASE_URL / MONGODB_URI / MONGODB_URL is not set.");
    process.exit(1);
  }
  await mongoose.connect(uri, { bufferCommands: false });
  const db = mongoose.connection.db!;
  console.log(`🔌 Connected to database "${db.databaseName}" — mode: ${apply ? "APPLY" : "DRY RUN"}`);

  const products = db.collection("products");

  // Diagnostics (no secrets): which cluster host am I on, and what do stored image URLs look like?
  const host = (() => {
    try {
      return new URL(uri!).host;
    } catch {
      return "(unparseable)";
    }
  })();
  const total = await products.countDocuments({});
  const withWomen = await products.countDocuments({ "images.src": { $regex: "WOMEN", $options: "i" } });
  const withEthnic = await products.countDocuments({ "images.src": { $regex: "ANGKON/ETHNIC_WEAR/", $options: "i" } });
  const sample = await products.findOne({ slug: "tawakkal-wada-deep-teal-blue" }, { projection: { slug: 1, images: 1 } });
  console.log(`Cluster host: ${host}`);
  console.log(`Products: ${total} total | ${withWomen} with "WOMEN" in an image URL | ${withEthnic} with ANGKON/ETHNIC_WEAR/`);
  console.log(`Sample tawakkal-wada-deep-teal-blue image[1]: ${sample?.images?.[1]?.src ?? "(product not found)"}
`);

  const cursor = products.find(
    { "images.src": { $regex: "WOMEN", $options: "i" } },
    { projection: { _id: 1, slug: 1, images: 1 } }
  );

  const backup: { _id: unknown; slug: string; images: Img[] }[] = [];
  const updates: { _id: unknown; slug: string; images: Img[] }[] = [];
  let skippedBroken = 0;
  let unchangedImages = 0;

  for await (const doc of cursor) {
    const slug = String(doc.slug || "");
    const original: Img[] = Array.isArray(doc.images) ? doc.images : [];
    const next: Img[] = [];
    let changed = false;

    for (const img of original) {
      const fixed = normalizeTawakkalWadaImageReference(slug, { src: String(img.src || ""), ...img }) as Img;
      const different = fixed.src !== img.src || fixed.public_id !== img.public_id;
      if (!different) {
        unchangedImages++;
        next.push(img);
        continue;
      }
      if (await urlWorks(String(fixed.src))) {
        next.push({ ...img, src: fixed.src, ...(fixed.public_id !== undefined ? { public_id: fixed.public_id } : {}) });
        changed = true;
        console.log(`  ✔ ${slug}\n      - ${img.src}\n      + ${fixed.src}`);
      } else {
        skippedBroken++;
        next.push(img);
        console.warn(`  ⚠ ${slug}: replacement does not exist on Cloudinary, left unchanged:\n      ${fixed.src}`);
      }
    }

    if (changed) {
      backup.push({ _id: doc._id, slug, images: original });
      updates.push({ _id: doc._id, slug, images: next });
    }
  }

  console.log(
    `\nSummary: ${updates.length} product(s) to update, ${skippedBroken} image(s) skipped (target missing), ${unchangedImages} image(s) already fine.`
  );

  if (!apply) {
    console.log("Dry run only — nothing written. Re-run with --apply to save these changes.");
  } else if (updates.length > 0) {
    const dir = path.resolve(process.cwd(), "backups");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `product-images-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    fs.writeFileSync(file, JSON.stringify(backup, null, 2), "utf8");
    console.log(`💾 Backup of original images written to ${file}`);

    const result = await products.bulkWrite(
      updates.map((u) => ({ updateOne: { filter: { _id: u._id as never }, update: { $set: { images: u.images } } } }))
    );
    console.log(`✅ Updated ${result.modifiedCount} product(s).`);
    console.log("Restore with: set each product's `images` back to the value in the backup file.");
  }

  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error("❌ Failed:", err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
