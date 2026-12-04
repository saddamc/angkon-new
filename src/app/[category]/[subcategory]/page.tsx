import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getCategoryTree, findCategoryPath, findCategoryPathBySlugs } from "@/server/categories/catalog-queries";

export const revalidate = 60;

interface Props {
  params: Promise<{ category: string; subcategory: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { category, subcategory } = await params;
  const tree = await getCategoryTree();
  const path = findCategoryPathBySlugs(tree, [category, subcategory]) || findCategoryPath(tree, subcategory);
  if (!path) return { title: "Category not found" };

  const node = path[path.length - 1];
  return {
    title: `${node.name} | ANGKON`,
  };
}

export default async function SubcategoryPage({ params, searchParams }: Props) {
  const { category, subcategory } = await params;
  const tree = await getCategoryTree();
  const path = findCategoryPathBySlugs(tree, [category, subcategory]) || findCategoryPath(tree, subcategory);
  if (!path) notFound();

  const sp = await searchParams;
  const qParams = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    if (typeof value === "string") qParams.set(key, value);
    else if (Array.isArray(value)) value.forEach((v) => qParams.append(key, v));
  }
  const queryString = qParams.toString() ? `?${qParams.toString()}` : "";

  // Canonical hierarchical path under /product-category/ (e.g. /men/polos -> /product-category/men/polos)
  const canonicalPath = `/product-category/${path.map((node) => node.slug).join("/")}${queryString}`;
  redirect(canonicalPath);
}
