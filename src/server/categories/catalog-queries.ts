import { cache } from "react";
import type { WooCategory } from "@/types/product";
import type { CategoryNode } from "@/types/catalog";
import { getDbCategories } from "@/server/categories/catalog-cache";
import REAL_CATEGORIES from "@/data/real-categories.json";

export const getAllCategories = cache(async (): Promise<WooCategory[]> => {
  try {
    const categories = await getDbCategories();
    if (Array.isArray(categories) && categories.length > 0) {
      return categories;
    }
  } catch (error) {
    console.warn("getAllCategories falling back to static catalog:", error);
  }

  return REAL_CATEGORIES as unknown as WooCategory[];
});

// Flat WooCommerce categories -> nested tree, keyed off `parent`. O(n), arbitrary depth.
export function buildCategoryTree(flat: WooCategory[]): CategoryNode[] {
  const byId = new Map<number, CategoryNode>();
  flat.forEach((category) => byId.set(category.id, { ...category, children: [] }));

  const roots: CategoryNode[] = [];
  byId.forEach((node) => {
    const parentId = node.parent ?? 0;
    const parent = parentId ? byId.get(parentId) : undefined;
    if (parent) {
      parent.children.push(node);
    } else {
      // Categories with parent === 0 (e.g. Ethnic Wear) always appear in root main categories,
      // even when also cross-listed under another department via linked_parents.
      roots.push(node);
    }
  });

  // Cross-link categories to their linked_parents
  flat.forEach((category) => {
    if (Array.isArray(category.linked_parents) && category.linked_parents.length > 0) {
      category.linked_parents.forEach((linkedParentId) => {
        const targetParent = byId.get(linkedParentId);
        if (targetParent && targetParent.id !== category.id && targetParent.id !== category.parent) {
          const alreadyExists = targetParent.children.some((child) => child.id === category.id);
          if (!alreadyExists) {
            const originalNode = byId.get(category.id);
            if (originalNode) {
              targetParent.children.push({
                ...originalNode,
                is_linked: true,
              });
            }
          }
        }
      });
    }
  });

  const sortRecursive = (nodes: CategoryNode[], visited: Set<number> = new Set()) => {
    nodes.sort(
      (a, b) => (a.menu_order ?? 0) - (b.menu_order ?? 0) || a.name.localeCompare(b.name)
    );
    for (const n of nodes) {
      if (visited.has(n.id)) continue;
      const nextVisited = new Set(visited);
      nextVisited.add(n.id);
      if (Array.isArray(n.children) && n.children.length > 0) {
        sortRecursive(n.children, nextVisited);
      }
    }
  };
  sortRecursive(roots);

  return roots;
}

export const getCategoryTree = cache(async (): Promise<CategoryNode[]> => {
  return buildCategoryTree(await getAllCategories());
});

// DFS for the node matching `slug`, returning the full ancestor chain (root-first) down to it.
export function findCategoryPath(tree: CategoryNode[], slug: string, visited: Set<number> = new Set()): CategoryNode[] | null {
  for (const node of tree) {
    if (visited.has(node.id)) continue;
    if (node.slug.toLowerCase() === slug.toLowerCase()) return [node];
    const nextVisited = new Set(visited);
    nextVisited.add(node.id);
    const childPath = findCategoryPath(node.children, slug, nextVisited);
    if (childPath) return [node, ...childPath];
  }
  return null;
}

// Match an exact multi-segment path down the tree
export function findCategoryPathBySlugs(tree: CategoryNode[], slugs: string[]): CategoryNode[] | null {
  if (slugs.length === 0) return null;
  const [first, ...rest] = slugs;
  const root = tree.find((node) => node.slug.toLowerCase() === first.toLowerCase());
  if (!root) return null;
  if (rest.length === 0) return [root];

  let current = root;
  const path: CategoryNode[] = [root];
  for (const s of rest) {
    const child = current.children.find((c) => c.slug.toLowerCase() === s.toLowerCase());
    if (!child) return null;
    path.push(child);
    current = child;
  }
  return path;
}

/** Canonical storefront URL for a category path, e.g. "/product-category/women/ethnic-wear/guzel". */
export function categoryPathHref(path: CategoryNode[]): string {
  return `/product-category/${path.map((node) => node.slug).join("/")}`;
}

/**
 * Canonical storefront URL for a category slug, or null when the slug is unknown.
 * Link here directly instead of to "/<slug>" or "/product-category/<slug>":
 * those short forms only redirect, which costs an extra round trip.
 */
export function canonicalCategoryHref(tree: CategoryNode[], slug: string): string | null {
  const path = findCategoryPath(tree, slug);
  return path ? categoryPathHref(path) : null;
}

export async function getCategoryBySlug(slug: string): Promise<WooCategory | null> {
  const flat = await getAllCategories();
  return flat.find((category) => category.slug.toLowerCase() === slug.toLowerCase()) ?? null;
}
