/**
 * System category rules.
 *
 * Pure helpers (no database access) so they can be unit-tested directly and
 * reused by API routes, services and the admin UI.
 *
 * Architectural rule: the "Uncategorized" category is a *fallback* for
 * products that have no legitimate merchandising category. It must never be
 * assigned alongside real categories, and it is never shown in the storefront.
 */

export const UNCATEGORIZED_SLUG = "uncategorized";
export const UNCATEGORIZED_NAME = "Uncategorized";
export const UNCATEGORIZED_SYSTEM_KEY = "UNCATEGORIZED";

export interface CategoryIdentityLike {
  id?: number | string | null;
  name?: string | null;
  slug?: string | null;
  parent?: number | null;
  isSystem?: boolean | null;
  systemKey?: string | null;
}

/** True for the single system-managed Uncategorized category. */
export function isUncategorizedCategory(category?: CategoryIdentityLike | null): boolean {
  if (!category) return false;
  if (category.systemKey && category.systemKey.toUpperCase() === UNCATEGORIZED_SYSTEM_KEY) return true;
  return String(category.slug ?? "").trim().toLowerCase() === UNCATEGORIZED_SLUG;
}

/**
 * Categories that cannot be renamed, moved, deactivated or deleted from the
 * admin UI (they are managed by the application, not by merchandisers).
 */
export function isProtectedCategory(category?: CategoryIdentityLike | null): boolean {
  if (!category) return false;
  return category.isSystem === true || isUncategorizedCategory(category);
}

/** Real merchandising categories in a product's category list. */
export function legitimateCategories<T extends CategoryIdentityLike>(categories: T[] | null | undefined): T[] {
  if (!Array.isArray(categories)) return [];
  return categories.filter((category) => !isUncategorizedCategory(category));
}

/**
 * A product needs the Uncategorized fallback when it has no legitimate
 * category left. Products that still belong to a real category must never be
 * moved to Uncategorized.
 */
export function needsUncategorizedFallback(categories: CategoryIdentityLike[] | null | undefined): boolean {
  return legitimateCategories(categories).length === 0;
}

/**
 * Normalise a category selection before persisting it:
 * - drop duplicates (by id)
 * - drop Uncategorized whenever at least one legitimate category exists
 */
export function normalizeCategorySelection<T extends CategoryIdentityLike>(categories: T[] | null | undefined): T[] {
  if (!Array.isArray(categories)) return [];
  const seen = new Set<string>();
  const unique = categories.filter((category) => {
    if (!category) return false;
    const key = category.id !== undefined && category.id !== null ? `id:${category.id}` : `slug:${category.slug ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const legitimate = legitimateCategories(unique);
  return legitimate.length > 0 ? legitimate : unique.filter((category) => isUncategorizedCategory(category));
}

/**
 * Every descendant id of `rootId` in a flat parent/child list. Used to block
 * circular moves and to know what a cascade delete would touch.
 */
export function collectDescendantIds(
  categories: { id: number; parent?: number | null }[],
  rootId: number,
): number[] {
  const byParent = new Map<number, number[]>();
  for (const category of categories) {
    const parent = Number(category.parent ?? 0);
    if (!byParent.has(parent)) byParent.set(parent, []);
    byParent.get(parent)!.push(category.id);
  }

  const out: number[] = [];
  const seen = new Set<number>([rootId]);
  const queue = [rootId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const childId of byParent.get(current) ?? []) {
      if (seen.has(childId)) continue;
      seen.add(childId);
      out.push(childId);
      queue.push(childId);
    }
  }
  return out;
}

/**
 * True when moving `categoryId` under `newParentId` would create a cycle
 * (the category is the new parent, or the new parent is one of its descendants).
 */
export function wouldCreateCycle(
  categories: { id: number; parent?: number | null }[],
  categoryId: number,
  newParentId: number,
): boolean {
  if (!newParentId || newParentId <= 0) return false;
  if (newParentId === categoryId) return true;
  return collectDescendantIds(categories, categoryId).includes(newParentId);
}
