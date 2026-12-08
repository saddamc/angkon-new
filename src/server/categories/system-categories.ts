import { connectToDatabase } from "@/server/db/mongodb";
import { Category, type ICategory } from "@/models/Category";
import {
  UNCATEGORIZED_NAME,
  UNCATEGORIZED_SLUG,
  UNCATEGORIZED_SYSTEM_KEY,
} from "@/lib/categories/system";

export interface CategoryRef {
  id: number;
  name: string;
  slug: string;
  parent: number;
}

/**
 * Idempotently make sure the single system-managed "Uncategorized" category
 * exists. Safe to call on every deploy, request or migration run:
 *
 * 1. Match the stable `systemKey` first (survives renames).
 * 2. Otherwise adopt an existing `uncategorized` slug so historical data keeps
 *    working.
 * 3. Otherwise create it with the next free numeric id.
 *
 * Call after connectToDatabase() (or let it connect itself).
 */
export async function ensureUncategorizedCategory(): Promise<ICategory> {
  await connectToDatabase();

  const existingByKey = await Category.findOne({ systemKey: UNCATEGORIZED_SYSTEM_KEY });
  if (existingByKey) {
    // Repair partial adoption (e.g. a record that was created before this system existed).
    if (!existingByKey.isSystem) {
      existingByKey.isSystem = true;
      await existingByKey.save();
    }
    return existingByKey;
  }

  const existingBySlug = await Category.findOne({ slug: UNCATEGORIZED_SLUG });
  if (existingBySlug) {
    existingBySlug.isSystem = true;
    existingBySlug.systemKey = UNCATEGORIZED_SYSTEM_KEY;
    existingBySlug.parent = 0;
    existingBySlug.is_active = true;
    await existingBySlug.save();
    return existingBySlug;
  }

  // Reserve a free numeric id without colliding with concurrent writers.
  for (let attempt = 0; attempt < 5; attempt++) {
    const highest = await Category.findOne({}).sort({ id: -1 }).select("id").lean();
    const nextId = Math.max(Number(highest?.id ?? 1000), 1000) + 1 + attempt;

    try {
      const created = await Category.create({
        id: nextId,
        name: UNCATEGORIZED_NAME,
        slug: UNCATEGORIZED_SLUG,
        parent: 0,
        linked_parents: [],
        // Sorts after every curated category.
        menu_order: 9999,
        description: "",
        count: 0,
        is_active: true,
        isSystem: true,
        systemKey: UNCATEGORIZED_SYSTEM_KEY,
        meta_data: [{ key: "_is_active", value: "true" }],
        image: null,
      });
      return created;
    } catch (error) {
      const code = (error as { code?: number } | undefined)?.code;
      // Duplicate key (id or slug): another writer won the race — re-read it.
      if (code === 11000) {
        const winner = await Category.findOne({
          $or: [{ systemKey: UNCATEGORIZED_SYSTEM_KEY }, { slug: UNCATEGORIZED_SLUG }],
        });
        if (winner) return winner;
        continue;
      }
      throw error;
    }
  }

  throw new Error("Could not create the system Uncategorized category");
}

/** The shape products store inside `categories[]`. */
export async function getUncategorizedRef(): Promise<CategoryRef> {
  const category = await ensureUncategorizedCategory();
  return {
    id: category.id,
    name: category.name,
    slug: category.slug,
    parent: category.parent ?? 0,
  };
}
