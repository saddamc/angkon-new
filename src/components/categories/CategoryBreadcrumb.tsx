import Link from "next/link";
import type { CategoryNode } from "@/types/catalog";
import { categoryDisplayName } from "@/lib/storefront/category-display";

export function CategoryBreadcrumb({
  path,
  basePrefix = "",
}: {
  path: CategoryNode[];
  basePrefix?: string;
}) {
  const prefix = basePrefix ? basePrefix : "";
  const href = (index: number) => prefix + "/" + path.slice(0, index + 1).map((c) => c.slug).join("/");

  return (
    <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[13px] sm:text-[14px] text-white/70 flex-wrap font-normal">
      <Link href="/" className="transition hover:text-white">
        Home
      </Link>
      {path.map((node, index) => {
        const isLast = index === path.length - 1;
        return (
          <span key={node.id} className="flex items-center gap-1.5">
            <span className="text-white/40 font-light">/</span>
            {isLast ? (
              <span className="text-white font-bold">{categoryDisplayName(node.name)}</span>
            ) : (
              <Link href={href(index)} className="transition hover:text-white">
                {categoryDisplayName(node.name)}
              </Link>
            )}
          </span>
        );
      })}
    </nav>
  );
}

