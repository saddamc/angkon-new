"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Check } from "lucide-react";
import type { WooProduct } from "@/types/product";
import { getDisplayPrice } from "@/lib/storefront/price";
import { useCartStore } from "@/store/cart-store";
import { QuickViewModal } from "@/components/product/quick-view-modal";
import { decodeEntities } from "@/lib/storefront/html";
import { getStockInfo } from "@/lib/storefront/stock";
import { trackAddToCart, generateEventId } from "@/lib/fpixel";
import { resolveColorStyle, getColorDisplayName } from "@/lib/storefront/color-swatches";

interface ProductCardProps {
  product: WooProduct;
  eager?: boolean;
}

export function ProductCard({ product, eager = false }: ProductCardProps) {
  const addItem = useCartStore((s) => s.addItem);
  const [added, setAdded] = useState(false);
  const [limitHit, setLimitHit] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [quickViewOpen, setQuickViewOpen] = useState(false);

  const pricing = useMemo(
    () => getDisplayPrice(product.regular_price || product.price, product.sale_price),
    [product.price, product.regular_price, product.sale_price],
  );

  const [primaryFailed, setPrimaryFailed] = useState(false);
  const [hoverFailed, setHoverFailed] = useState(false);
  const FALLBACK_IMAGE = "/placeholder.webp";

  const rawPrimary = product.images[0]?.src;
  const rawHover = product.images[1]?.src;

  const primaryImage = primaryFailed || !rawPrimary
    ? FALLBACK_IMAGE
    : rawPrimary;
  const hoverImage = hoverFailed || !rawHover
    ? primaryImage
    : rawHover;

  const stockInfo = getStockInfo(product);
  const inStock = stockInfo.inStock;
  const discountPct = pricing.hasSale ? Math.round((1 - pricing.current / pricing.regular) * 100) : 0;
  const isNew = useMemo(() => {
    if (product.tags?.some((t) => /new/i.test(t.name) || /new/i.test(t.slug))) return true;
    if (!product.createdAt) return false;
    const createdTime = new Date(product.createdAt).getTime();
    if (isNaN(createdTime)) return false;
    // eslint-disable-next-line react-hooks/purity
    return (Date.now() - createdTime) / (1000 * 60 * 60 * 24) <= 14;
  }, [product.createdAt, product.tags]);
  const insideFee = parseInt(product.meta_data?.slice().reverse().find(m => m.key === "_delivery_inside")?.value || "60");
  const outsideFee = parseInt(product.meta_data?.slice().reverse().find(m => m.key === "_delivery_outside")?.value || "100");

  const hasOptions =
    (Boolean(product.sizes && product.sizes.length > 1)) ||
    (Boolean(product.colors && product.colors.length > 0));

  const handleAddToCart = (e: React.MouseEvent) => {
    e.preventDefault();
    if (!inStock) return;
    
    if (hasOptions) {
      setQuickViewOpen(true);
      return;
    }

    const cartEventId = generateEventId("cart");
    const addedQty = addItem({
      productId: product.id,
      slug: product.slug,
      name: product.name,
      image: primaryImage,
      price: pricing.current,
      size: product.sizes?.[0] || "",
      color: product.colors?.[0] || "",
      quantity: 1,
      maxQuantity: stockInfo.maxQty,
      shippingClassId: product.shipping_class_id ?? 0,
      deliveryInside: insideFee,
      deliveryOutside: outsideFee,
    });
    if (addedQty === 0) {
      setLimitHit(true);
      setTimeout(() => setLimitHit(false), 2500);
      return;
    }

    trackAddToCart({
      content_name: product.name,
      content_ids: [String(product.id)],
      content_type: "product",
      contents: [
        {
          id: String(product.id),
          quantity: 1,
          item_price: pricing.current,
        },
      ],
      value: pricing.current,
      currency: "BDT",
      event_id: cartEventId,
    });

    setAdded(true);
    setTimeout(() => setAdded(false), 2000);
  };

  return (
    <>
      <article 
        className="group relative flex flex-col justify-between bg-transparent rounded-none transition-all duration-200"
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        {/* ── 1. Image Container (Portrait 3:4 matching luxury fashion photography) ── */}
        <div className="relative aspect-[3/4] w-full overflow-hidden bg-[#42070e] border border-[#E1B76F]/20 rounded-none shadow-sm">
          {/* Top Badges (NEW, Sale, Sold Out) */}
          <div className="absolute left-2 top-2 z-10 flex items-center gap-1.5 flex-wrap pointer-events-none">
            {isNew && (
              <span className="inline-flex items-center justify-center rounded-full bg-[#E1B76F] text-[#3d060b] px-2 py-0.5 text-[9px] font-black uppercase tracking-wider shadow-md border border-[#fff5db]/50">
                NEW
              </span>
            )}
            {discountPct > 0 && (
              <span className="flex h-6 w-6 sm:h-7 sm:w-7 items-center justify-center rounded-full bg-[#530911] text-[9px] font-black uppercase text-white border border-[#E1B76F]/40 shadow-md">
                Sale!
              </span>
            )}
          </div>

          {/* Out of stock: clear label on the image itself */}
          {!inStock && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-red-600 border-t border-red-300/60 py-1.5 text-center text-[11px] font-black uppercase tracking-widest text-white">
              Out of Stock
            </div>
          )}

          {/* Product Image with Hover Flip */}
          <Link
            href={`/products/${product.slug}`}
            className="absolute inset-0 z-0 flex items-center justify-center"
            tabIndex={-1}
            aria-label={product.name}
          >
            <Image
              src={primaryImage}
              alt={decodeEntities(product.name)}
              fill
              sizes="(max-width: 640px) 50vw, (max-width: 1024px) 25vw, 12.5vw"
              priority={eager}
              loading={eager ? "eager" : "lazy"}
              fetchPriority={eager ? "high" : "auto"}
              onError={() => setPrimaryFailed(true)}
              className={`object-cover object-top transition-opacity duration-300 ${
                isHovered && product.images.length > 1 ? "opacity-0" : "opacity-100"
              }`}
            />
            {product.images.length > 1 && (
              <Image
                src={hoverImage}
                alt=""
                fill
                loading="lazy"
                onError={() => setHoverFailed(true)}
                className={`object-cover object-top transition-opacity duration-300 ${
                  isHovered ? "opacity-100" : "opacity-0"
                }`}
                sizes="(max-width: 640px) 50vw, (max-width: 1024px) 25vw, 12.5vw"
              />
            )}
          </Link>
        </div>

        {/* ── 2. Product Information ── */}
        <div className="flex flex-1 flex-col justify-between pt-2.5 pb-1 text-left bg-transparent">
          <div>
            {/* Product Title */}
            <Link href={`/products/${product.slug}`} className="block">
              <h3 className="line-clamp-2 text-[12px] sm:text-[12.5px] font-normal leading-[1.3] text-white transition-colors hover:text-white">
                {decodeEntities(product.name)}
              </h3>
            </Link>
          </div>

          <div className="mt-1">
            {/* Color Swatches Preview on Collection Cards */}
            {product.colors && product.colors.length > 0 && (
              <div className="flex items-center gap-1.5 mb-2" title={`Colors: ${product.colors.map(getColorDisplayName).join(", ")}`}>
                {product.colors.slice(0, 5).map((col) => {
                  const style = resolveColorStyle(col);
                  return (
                    <span
                      key={col}
                      className={`h-2.5 w-2.5 rounded-full border shadow-2xs ${
                        style.isLight ? "border-stone-400" : "border-white/30"
                      }`}
                      style={{ backgroundColor: style.bg }}
                    />
                  );
                })}
                {product.colors.length > 5 && (
                  <span className="text-[10px] text-white/60">+{product.colors.length - 5}</span>
                )}
              </div>
            )}

            {/* Price */}
            <div className="flex items-center gap-1.5 mb-2">
              <span className="text-[12.5px] sm:text-[13px] font-bold text-[#E1B76F]">
                Tk{pricing.current.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
              {pricing.hasSale && (
                <span className="text-[11px] text-white/60 line-through font-normal">
                  Tk{pricing.regular.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              )}
            </div>

            {/* Stock: out-of-stock is shown on the image; only a cart-limit warning appears here */}
            {limitHit && (
              <p role="alert" className="mb-2 text-[11px] font-semibold text-red-300">
                Only {stockInfo.maxQty} available — already in your cart
              </p>
            )}

            {/* Action Button: Luxury Maroon & Gold Pill Button */}
            <button
              type="button"
              disabled={!inStock}
              onClick={handleAddToCart}
              className={`inline-flex w-fit items-center justify-center rounded-full px-3.5 py-1 text-[11px] font-bold transition-colors duration-200 active:scale-95 ${
                added
                  ? "bg-[#E1B76F] text-[#530911]"
                  : "bg-[#530911] border border-[#E1B76F]/40 text-white hover:bg-[#680c16] hover:border-[#E1B76F]"
              } disabled:opacity-40 disabled:cursor-not-allowed`}
            >
              {added ? (
                <span className="flex items-center gap-1">
                  <Check className="w-3 h-3" /> Added
                </span>
              ) : hasOptions ? (
                "Select options"
              ) : (
                "Add to cart"
              )}
            </button>
          </div>
        </div>
      </article>

      {/* Quick View Modal */}
      <QuickViewModal
        product={product}
        isOpen={quickViewOpen}
        onClose={() => setQuickViewOpen(false)}
      />
    </>
  );
}
