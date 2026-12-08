import { isProtectedCategory } from "@/lib/categories/system";
import fs from "fs";
import path from "path";
import { Category } from "@/models/Category";
import { Product } from "@/models/Product";
import {
  createCloudinaryFolder,
  buildCategoryFolderPath,
  buildCloudinaryFolderPath,
} from "@/server/integrations/cloudinary";
import { getAllDbCategoriesIncludingInactive, invalidateCategoriesCache } from "@/server/categories/catalog-cache";
import { cleanCategoryInput, slugifyCategory } from "../category-input";
import { publishCatalogChange } from "@/server/catalog/catalog-sync";

export { slugifyCategory };

export function syncRealCategoriesFile(updater: (cats: Record<string, unknown>[]) => Record<string, unknown>[]) {
  try {
    const jsonPath = path.resolve(process.cwd(), "src/data/real-categories.json");
    if (fs.existsSync(jsonPath)) {
      const raw = JSON.parse(fs.readFileSync(jsonPath, "utf-8"));
      const updated = updater(raw);
      fs.writeFileSync(jsonPath, JSON.stringify(updated, null, 2), "utf-8");
    }
  } catch (err) {
    console.warn("Failed to sync src/data/real-categories.json:", err);
  }
}

export async function getAdminCategories() {
  let categories: any[] = [];
  try {
    const dbCats = await Category.find({})
      .sort({ parent: 1, menu_order: 1, name: 1 })
      .lean();

    if (dbCats && dbCats.length > 0) {
      categories = dbCats.map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        parent: c.parent ?? 0,
        linked_parents: Array.isArray(c.linked_parents) ? c.linked_parents : [],
        menu_order: c.menu_order ?? 0,
        description: c.description ?? "",
        count: c.count ?? 0,
        is_active: c.is_active !== false,
        meta_data: Array.isArray(c.meta_data) ? c.meta_data.map((m: any) => ({ key: m.key, value: m.value })) : [],
        image: c.image ? { id: c.image.id, src: c.image.src, alt: c.image.alt } : null,
        isSystem: isProtectedCategory(c),
      }));
    }
  } catch (dbErr) {
    console.warn("Direct MongoDB categories fetch error, checking cache helper:", dbErr);
  }

  if (!categories || categories.length === 0) {
    categories = (await getAllDbCategoriesIncludingInactive()) || [];
  }

  if (categories && categories.length > 0) {
    const direct = new Map<number, number>();
    const subtree = new Map<number, Set<number>>();
    try {
      const prods = await Product.find({}).select("id categories.id").lean();
      const parentOf = new Map<number, number>(categories.map((c) => [c.id, c.parent || 0]));
      const linkedParentsOf = new Map<number, number[]>(categories.map((c) => [c.id, Array.isArray(c.linked_parents) ? c.linked_parents : []]));
      for (const p of prods) {
        for (const ref of p.categories || []) {
          direct.set(ref.id, (direct.get(ref.id) ?? 0) + 1);
          const queue: number[] = [ref.id];
          const seen = new Set<number>();
          while (queue.length > 0) {
            const cur = queue.shift()!;
            if (seen.has(cur)) continue;
            seen.add(cur);
            if (!subtree.has(cur)) subtree.set(cur, new Set());
            subtree.get(cur)!.add(p.id);

            const pId = parentOf.get(cur);
            if (pId && !seen.has(pId)) queue.push(pId);
            const lParents = linkedParentsOf.get(cur) || [];
            for (const lp of lParents) {
              if (lp && !seen.has(lp)) queue.push(lp);
            }
          }
        }
      }
    } catch (countErr) {
      console.warn("Product count error:", countErr);
    }

    return categories.map((c) => ({
      ...c,
      direct_count: direct.get(c.id) ?? 0,
      count: subtree.get(c.id)?.size ?? direct.get(c.id) ?? 0,
    }));
  }

  return categories;
}

export async function createAdminCategory(body: any) {
  const cleaned = cleanCategoryInput(body);
  const name = cleaned.name || "Category";

  let baseSlug = cleaned.slug ? slugifyCategory(cleaned.slug) : slugifyCategory(name);
  if (!baseSlug) baseSlug = `category-${Date.now()}`;

  let slug = baseSlug;
  for (let n = 2; await Category.exists({ slug }); n++) {
    slug = `${baseSlug}-${n}`;
  }

  let newId = Number(body.id);
  if (!newId || isNaN(newId)) {
    const highest = await Category.findOne({}).sort({ id: -1 }).select("id").lean();
    newId = (highest?.id || 100) + 1;
  }

  const categoryDoc = await Category.create({
    id: newId,
    name,
    slug,
    parent: cleaned.parent || 0,
    linked_parents: cleaned.linked_parents || [],
    description: cleaned.description || "",
    menu_order: cleaned.menu_order ?? 0,
    count: 0,
    is_active: cleaned.is_active !== false,
    meta_data: cleaned.meta_data || [],
    image: cleaned.image || null,
  });

  try {
    const ancestors: string[] = [slug];
    if (cleaned.parent && Number(cleaned.parent) > 0) {
      const allCats = await Category.find({}).select("id slug name parent").lean();
      const byId = new Map(allCats.map((c) => [c.id, c]));
      const seen = new Set<number>();
      let curr: number | undefined = Number(cleaned.parent);
      while (curr && curr > 0 && !seen.has(curr)) {
        seen.add(curr);
        const node = byId.get(curr);
        if (!node) break;
        ancestors.unshift(node.slug || node.name);
        curr = node.parent && node.parent > 0 ? node.parent : undefined;
      }
    }
    await createCloudinaryFolder(buildCategoryFolderPath({ ancestors }));
    await createCloudinaryFolder(buildCloudinaryFolderPath({ ancestors }));
  } catch (cloudErr) {
    console.warn("Could not create Cloudinary folder for category:", cloudErr);
  }

  syncRealCategoriesFile((cats) => {
    return [
      ...cats,
      {
        id: newId,
        name,
        slug,
        parent: cleaned.parent || 0,
        linked_parents: cleaned.linked_parents || [],
        description: cleaned.description || "",
        menu_order: cleaned.menu_order ?? 0,
        count: 0,
        is_active: cleaned.is_active !== false,
        image: cleaned.image || null,
      },
    ];
  });

  invalidateCategoriesCache();
  await publishCatalogChange();

  return categoryDoc;
}
