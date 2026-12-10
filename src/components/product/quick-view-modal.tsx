"use client";

import { useState, useMemo } from "react";
import Image from "next/image";
import Link from "next/link";
import { X, ShoppingBag, Check, ArrowRight } from "lucide-react";
import type { WooProduct } from "@/types/product";
import { formatPrice, getDisplayPrice } from "@/lib/storefront/price";
import { useCartStore } from "@/store/cart-store";
import { decodeEntities } from "@/lib/storefront/html";
import { getStockInfo } from "@/lib/storefront/stock";
import { StockBadge } from "@/components/product/stock-badge";
import { trackAddToCart, generateEventId } from "@/lib/fpixel";
import { resolveColorStyle, getColorDisplayName } from "@/lib/storefront/color-swatches";
import { QuantitySelector } from "@/components/product/quantity-selector";

interface QuickViewModalProps {
  product: WooProduct;
  isOpen: boolean;
  onClose: () => void;
}

export function QuickViewModal({ product, isOpen, onClose }: QuickViewModalProps) {
  const [selectedImage, setSelectedImage] = useState(0);
  const [selectedSize, setSelectedSize] = useState<string>(product.sizes?.[0] || "");
  const [selectedColor, setSelectedColor] = useState<string>(product.colors?.[0] || "");
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);
  const [stockWarning, setStockWarning] = useState<string | null>(null);

  const addItem = useCartStore((s) => s.addItem);

  const availableColors = useMemo(() => {
    if (product.colors && product.colors.length > 0) {
      return product.colors;
    }
    const colorAttr = product.attributes?.find(
      (a) =>
        a.name.toLowerCase() === "color" ||
        a.name.toLowerCase() === "colors" ||
        a.name.toLowerCase() === "colour" ||
        a.name.toLowerCase() === "colours"
    );
    if (colorAttr && colorAttr.options && colorAttr.options.length > 0) {
      return colorAttr.options;
    }
    return [];
  }, [product.colors, product.attributes]);

  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const FALLBACK_IMAGE = "/placeholder.webp";

  const markFailed = (src: string | undefined) => {
    if (!src) return;
    setFailedImages((prev) => ({ ...prev, [src]: true }));
  };

  const resolveSrc = (src: string | undefined) => {
    if (!src || failedImages[src]) return FALLBACK_IMAGE;
    return src;
  };

  if (!isOpen) return null;

  const pricing = getDisplayPrice(product.regular_price || product.price, product.sale_price);
  const stockInfo = getStockInfo(product);
  const inStock = stockInfo.inStock;
  const discountPct = pricing.hasSale ? Math.round((1 - pricing.current / pricing.regular) * 100) : 0;
  const rawPrimary = product.images[selectedImage]?.src || product.images[0]?.src;
  const primaryImage = resolveSrc(rawPrimary);

  const insideFee = parseInt(product.meta_data?.slice().reverse().find((m) => m.key === "_delivery_inside")?.value || "60");
  const outsideFee = parseInt(product.meta_data?.slice().reverse().find((m) => m.key === "_delivery_outside")?.value || "100");

  const handleAddToCart = () => {
    if (!inStock) return;
    const cartEventId = generateEventId("cart");
    const addedQty = addItem({
      productId: product.id,
      slug: product.slug,
      name: product.name,
      image: product.images[0]?.src || primaryImage,
      price: pricing.current,
      size: selectedSize || product.sizes?.[0] || "",
      color: selectedColor || availableColors[0] || "",
      quantity,
      maxQuantity: stockInfo.maxQty,
      shippingClassId: product.shipping_class_id ?? 0,
      deliveryInside: insideFee,
      deliveryOutside: outsideFee,
    });
    if (addedQty === 0) {
      setStockWarning(`You already have all ${stockInfo.maxQty} available in your cart.`);
      return;
    }
    if (addedQty < quantity) {
      setStockWarning(`Only ${stockInfo.maxQty} available in stock. We added ${addedQty} to your cart.`);
    } else {
      setStockWarning(null);
    }
    trackAddToCart({
      content_name: product.name,
      content_ids: [String(product.id)],
      content_type: "product",
      contents: [
        {
          id: String(product.id),
          quantity: addedQty,
          item_price: pricing.current,
        },
      ],
      value: pricing.current * addedQty,
      currency: "BDT",
      event_id: cartEventId,
    });
    setAdded(true);
    setTimeout(() => {
      setAdded(false);
      onClose();
    }, 600);
  };

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div 
        className="fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
        onClick={onClose} 
      />

      {/* Modal Dialog */}
      <div className="relative z-10 w-full max-w-3xl overflow-hidden rounded-2xl border border-[#E1B76F]/30 bg-[#530911] shadow-2xl text-white max-h-[90vh] flex flex-col md:flex-row">
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute right-4 top-4 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-[#42070e] border border-[#E1B76F]/30 text-white hover:bg-[#680c16] hover:text-white transition"
          aria-label="Close Quick View"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Left: Images */}
        <div className="w-full md:w-1/2 p-6 flex flex-col justify-between border-b md:border-b-0 md:border-r border-[#E1B76F]/20 bg-[#42070e]">
          <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl bg-[#2d0302] border border-[#E1B76F]/30">
            <Image
              src={primaryImage}
              alt={product.name}
              fill
              className="object-cover object-top"
              sizes="(max-width: 768px) 100vw, 50vw"
              onError={() => markFailed(rawPrimary)}
            />
            {discountPct > 0 && (
              <span className="absolute left-3 top-3 rounded-full bg-[#530911] border border-[#E1B76F]/50 px-2.5 py-1 text-[11px] font-black uppercase text-white">
                -{discountPct}%
              </span>
            )}
            {!inStock && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-red-600 border-t border-red-300/60 py-2 text-center text-xs font-black uppercase tracking-widest text-white">
                Out of Stock
              </div>
            )}
          </div>

          {/* Thumbnail row */}
          {product.images.length > 1 && (
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
              {product.images.slice(0, 12).map((img, i) => (
                <button
                  key={i}
                  onClick={() => setSelectedImage(i)}
                  className={`relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border transition ${
                    selectedImage === i ? "border-[#E1B76F] ring-1 ring-[#E1B76F]" : "border-[#E1B76F]/20 opacity-60 hover:opacity-100"
                  }`}
                >
                  <Image
                    src={resolveSrc(img.src)}
                    alt=""
                    fill
                    sizes="56px"
                    className="object-cover object-top"
                    onError={() => markFailed(img.src)}
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right: Info & Actions */}
        <div className="w-full md:w-1/2 p-6 flex flex-col justify-between overflow-y-auto bg-[#530911]">
          <div>
            {product.categories?.[0] && (
              <span className="text-[11px] font-bold uppercase tracking-widest text-white/70">
                {product.categories[0].name}
              </span>
            )}
            <h2 className="mt-1 font-heading text-xl sm:text-2xl font-bold text-white leading-tight">
              {decodeEntities(product.name)}
            </h2>

            {/* Price */}
            <div className="mt-3 flex items-baseline gap-3">
              <span className="font-heading text-2xl font-black text-[#E1B76F]">
                {formatPrice(pricing.current)}
              </span>
              {pricing.hasSale && (
                <span className="text-sm text-white/50 line-through">
                  {formatPrice(pricing.regular)}
                </span>
              )}
            </div>

            {/* Stock indicator */}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <StockBadge stock={stockInfo} />
              {inStock && <span className="text-xs text-white/80">Ready to dispatch</span>}
            </div>

            {/* Color selection */}
            {availableColors.length > 0 && (
              <div className="mt-5">
                <span className="block text-[12px] font-bold uppercase tracking-wider text-white/80 mb-2">
                  Select Color: <strong className="text-white">{getColorDisplayName(selectedColor || availableColors[0])}</strong>
                </span>
                <div className="flex flex-wrap gap-2">
                  {availableColors.map((col) => {
                    const isSelected = (selectedColor || availableColors[0]) === col;
                    const style = resolveColorStyle(col);
                    const displayName = getColorDisplayName(col);
                    return (
                      <button
                        key={col}
                        type="button"
                        onClick={() => setSelectedColor(col)}
                        className={`h-9 min-w-[36px] inline-flex items-center gap-2 rounded-lg px-3 text-xs font-bold uppercase transition ${
                          isSelected
                            ? "border border-[#E1B76F] bg-[#530911] text-white ring-1 ring-[#E1B76F] shadow-sm"
                            : "border border-[#E1B76F]/30 bg-[#42070e] text-white/80 hover:border-[#E1B76F] hover:text-[#E1B76F]"
                        }`}
                      >
                        <span
                          className={`h-3 w-3 rounded-full shrink-0 border transition-transform ${
                            isSelected ? "border-white scale-110 shadow-xs" : style.isLight ? "border-stone-400" : "border-white/40"
                          }`}
                          style={{
                            backgroundColor: style.bg,
                          }}
                        />
                        <span>{displayName}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Size selection */}
            {product.sizes && product.sizes.length > 0 && (
              <div className="mt-6">
                <span className="block text-[12px] font-bold uppercase tracking-wider text-white/80 mb-2">
                  Select Size: <strong className="text-white">{selectedSize}</strong>
                </span>
                <div className="flex flex-wrap gap-2">
                  {product.sizes.map((size) => (
                    <button
                      key={size}
                      type="button"
                      onClick={() => setSelectedSize(size)}
                      className={`h-9 min-w-[36px] rounded-lg px-3 text-xs font-bold uppercase transition ${
                        selectedSize === size
                          ? "border border-[#E1B76F] bg-[#530911] text-white ring-1 ring-[#E1B76F] shadow-sm"
                          : "border border-[#E1B76F]/30 bg-[#42070e] text-white/80 hover:border-[#E1B76F] hover:text-[#E1B76F]"
                      }`}
                    >
                      {size}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Quantity */}
            <div className="mt-6 flex items-center gap-3">
              <span className="text-[12px] font-bold uppercase tracking-wider text-white/80">
                Qty:
              </span>
              <QuantitySelector
                value={quantity}
                onChange={(q) => {
                  setQuantity(q);
                  setStockWarning(null);
                }}
                min={1}
                max={stockInfo.maxQty}
                limitMessage={`Only ${stockInfo.maxQty} available in stock`}
                disabled={!inStock}
                size="sm"
                ariaLabel={`Quantity for ${product.name}`}
              />
            </div>
            {stockWarning && (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-red-400/60 bg-red-600/20 px-3 py-2 text-[12px] font-semibold text-red-200"
              >
                {stockWarning}
              </p>
            )}
          </div>

          <div className="mt-8 space-y-3">
            {/* Add to Cart button */}
            <button
              type="button"
              disabled={!inStock}
              onClick={handleAddToCart}
              className={`w-full flex items-center justify-center gap-2 rounded-full py-3 text-sm font-bold uppercase tracking-wider transition-all shadow-sm ${
                added
                  ? "bg-[#680c16] text-white border border-[#E1B76F]"
                  : "bg-[#530911] text-white border border-[#E1B76F]/50 hover:bg-[#680c16] hover:border-[#E1B76F]"
              } disabled:opacity-50 disabled:cursor-not-allowed`}
            >
              {added ? (
                <>
                  <Check className="w-4 h-4" /> Added to Cart
                </>
              ) : (
                <>
                  <ShoppingBag className="w-4 h-4" /> Select options
                </>
              )}
            </button>

            {/* View Full Product link */}
            <Link
              href={`/products/${product.slug}`}
              onClick={onClose}
              className="flex items-center justify-center gap-1.5 py-1 text-xs font-bold uppercase tracking-wider text-white/70 hover:text-[#E1B76F] transition"
            >
              View Full Details <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
