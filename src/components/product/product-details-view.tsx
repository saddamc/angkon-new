"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Ruler,
  Search,
  ShoppingBag,
  Truck,
} from "lucide-react";
import { QuantitySelector } from "@/components/product/quantity-selector";
import { ProductShareStrip } from "@/components/product/product-share-strip";
import { ProductImageLightbox } from "@/components/product/product-image-lightbox";
import {
  ReadyToWearSizeGuideModal,
  ReadyToWearSizeGuideContent,
} from "@/components/product/ready-to-wear-size-guide-modal";
import { getProductSizeChart, isMultiSectionSizeChart } from "@/lib/storefront/size-chart";
import { useCartStore } from "@/store/cart-store";
import type { WooProduct } from "@/types/product";
import { getDisplayPrice } from "@/lib/storefront/price";
import { getStockInfo } from "@/lib/storefront/stock";
import { StockBadge } from "@/components/product/stock-badge";
import { fixPlainTextTablesAndLists } from "@/lib/storefront/rich-text";
import { saveRecentlyViewed } from "@/lib/storefront/recently-viewed";
import { trackViewContent, trackAddToCart, generateEventId } from "@/lib/fpixel";
import { resolveColorStyle, getColorDisplayName } from "@/lib/storefront/color-swatches";

/* ── Helpers ────────────────────────────────────────────────────────── */

function RichText({ html, className = "" }: { html: string; className?: string }) {
  if (!html) return null;
  const cleanHtml = html
    .replace(/<div[^>]*class="[^"]*mt-6[^"]*"[^>]*>[\s\S]*?size-chart[\s\S]*?<\/div>/gi, "")
    .replace(/<p[^>]*>[\s\S]*?size-chart[\s\S]*?<\/p>/gi, "");
  if (/<[a-z][\s\S]*>/i.test(cleanHtml)) {
    return (
      <div
        className={`product-prose text-neutral-800 ${className}`}
        dangerouslySetInnerHTML={{ __html: fixPlainTextTablesAndLists(cleanHtml) }}
      />
    );
  }
  const paragraphs = cleanHtml.trim().split(/\n{2,}/);
  return (
    <div className={`product-prose text-neutral-800 ${className}`}>
      {paragraphs.map((para, i) => (
        <p key={i}>
          {para.split("\n").map((line, j, arr) => (
            <span key={j}>
              {line}
              {j < arr.length - 1 && <br />}
            </span>
          ))}
        </p>
      ))}
    </div>
  );
}

/* ── Main Component ─────────────────────────────────────────────────── */

type Tab = "Description" | "Additional information" | "Size Guide";

export function ProductDetailsView({
  product,
  categoryHrefs = {},
}: {
  product: WooProduct;
  /** Canonical category URL by slug, worked out on the server. */
  categoryHrefs?: Record<string, string>;
}) {
  const categoryHref = (slug: string) => categoryHrefs[slug] ?? `/product-category/${slug}`;
  const [activeImage, setActiveImage] = useState(0);
  const [size, setSize] = useState("");
  const [color, setColor] = useState("");
  const [optionError, setOptionError] = useState(false);
  const [colorError, setColorError] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [stockWarning, setStockWarning] = useState<string | null>(null);
  const [added, setAdded] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>("Description");
  const [showStickyBar, setShowStickyBar] = useState(false);
  const [isZoomed, setIsZoomed] = useState(false);
  const [sizeGuideOpen, setSizeGuideOpen] = useState(false);
  const [zoomPos, setZoomPos] = useState({ x: 50, y: 50 });
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);

  const openLightbox = useCallback((index?: number) => {
    setLightboxIndex(typeof index === "number" ? index : activeImage);
    setLightboxOpen(true);
  }, [activeImage]);

  useEffect(() => {
    const handleScroll = () => {
      setShowStickyBar(window.scrollY > 450);
    };
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    if (product?.id) {
      saveRecentlyViewed({
        id: product.id,
        name: product.name,
        slug: product.slug,
        price: product.price || product.regular_price || "0",
        image: product.images?.[0]?.src,
      });
    }
  }, [product]);

  const insideFee = parseInt(product.meta_data?.slice().reverse().find(m => m.key === "_delivery_inside")?.value || "60");
  const outsideFee = parseInt(product.meta_data?.slice().reverse().find(m => m.key === "_delivery_outside")?.value || "120");

  const pricing = useMemo(
    () => getDisplayPrice(product.regular_price || product.price, product.sale_price),
    [product.price, product.regular_price, product.sale_price],
  );
  const currentPrice = pricing.current;
  const stockInfo = getStockInfo(product);
  const isNew = useMemo(() => {
    if (product.tags?.some((t) => /new/i.test(t.name) || /new/i.test(t.slug))) return true;
    if (!product.createdAt) return false;
    const createdTime = new Date(product.createdAt).getTime();
    if (isNaN(createdTime)) return false;
    // eslint-disable-next-line react-hooks/purity
    return (Date.now() - createdTime) / (1000 * 60 * 60 * 24) <= 14;
  }, [product.createdAt, product.tags]);

  useEffect(() => {
    if (product?.id) {
      trackViewContent({
        content_name: product.name,
        content_category: product.categories?.[0]?.name || "Apparel",
        content_ids: [product.id],
        value: currentPrice,
        currency: "BDT",
      });
    }
  }, [product?.id, product?.name, product?.categories, currentPrice]);

  const FALLBACK_PRODUCT_IMAGE = "/placeholder.webp";
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const markImageFailed = (src: string | undefined) => {
    if (!src) return;
    setFailedImages((prev) => (prev[src] ? prev : { ...prev, [src]: true }));
  };

  const resolveImageSrc = useCallback(
    (src: string | undefined): string => {
      if (!src) return FALLBACK_PRODUCT_IMAGE;
      return failedImages[src] ? FALLBACK_PRODUCT_IMAGE : src;
    },
    [failedImages]
  );

  const images = useMemo(() => {
    return product.images && product.images.length > 0
      ? product.images
      : [{ id: 0, src: FALLBACK_PRODUCT_IMAGE, alt: product.name, name: product.name }];
  }, [product.images, product.name]);
  const rawActiveImg = images[activeImage]?.src ?? images[0]?.src;
  const activeImg = resolveImageSrc(rawActiveImg);
  const discountPct = pricing.hasSale ? Math.round((1 - pricing.current / pricing.regular) * 100) : 0;

  // Touch gesture support for fluid mobile gallery browsing
  const touchStartX = useRef<number | null>(null);
  const touchEndX = useRef<number | null>(null);
  const isSwiping = useRef<boolean>(false);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.targetTouches[0].clientX;
    isSwiping.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    touchEndX.current = e.targetTouches[0].clientX;
    if (touchStartX.current !== null && Math.abs(touchStartX.current - e.targetTouches[0].clientX) > 10) {
      isSwiping.current = true;
    }
  };

  const handleTouchEnd = () => {
    if (touchStartX.current === null || touchEndX.current === null) return;
    const distance = touchStartX.current - touchEndX.current;
    if (distance > 45 && images.length > 1) {
      // Swiped left -> next image
      setIsZoomed(false);
      setActiveImage((prev) => (prev < images.length - 1 ? prev + 1 : 0));
    } else if (distance < -45 && images.length > 1) {
      // Swiped right -> previous image
      setIsZoomed(false);
      setActiveImage((prev) => (prev > 0 ? prev - 1 : images.length - 1));
    }
    touchStartX.current = null;
    touchEndX.current = null;
  };

  // Available colors (from product.colors or attributes[Color])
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

  // Genuine customer selectable variation attributes (e.g. Size)
  const variationAttrs = useMemo(() => {
    if (product.sizes && product.sizes.length > 0) {
      return [{ id: 0, name: "Size", options: product.sizes, visible: true }];
    }
    const sizeAttr = product.attributes?.find(
      (a) => a.name.toLowerCase() === "size" || a.name.toLowerCase() === "sizes"
    );
    if (sizeAttr && sizeAttr.options && sizeAttr.options.length > 0) {
      return [sizeAttr];
    }
    const nonSpecAttrs = (product.attributes || []).filter((a) => {
      const name = a.name.toLowerCase().trim();
      const staticSpecs = [
        "brand", "collection", "outfit", "style", "occasion", "color", "colors", "colour", "colours",
        "fabric", "material", "pattern", "type", "piece", "season", "kameez", "trouser", "dupatta"
      ];
      return !staticSpecs.includes(name) && a.options && a.options.length > 1;
    });
    return nonSpecAttrs;
  }, [product.attributes, product.sizes]);

  const hasSizeGuide = useMemo(() => {
    const metaChart = getProductSizeChart(product);
    if (metaChart && isMultiSectionSizeChart(metaChart) && metaChart.enabled === false) {
      return false;
    }
    const isApparel =
      product.categories?.some((c) =>
        /women|men|ethnic|suit|dress|clothing|kameez|sharee|panjabi/i.test(c.name || c.slug)
      ) ||
      product.name.toLowerCase().includes("tawakkal") ||
      product.name.toLowerCase().includes("wada") ||
      product.name.toLowerCase().includes("safaidah") ||
      (product.sizes && product.sizes.length > 0) ||
      Boolean(product.attributes?.some((a) => a.name.toLowerCase() === "size"));
    return Boolean(isApparel);
  }, [product]);

  const tabs: Tab[] = useMemo(() => {
    return hasSizeGuide
      ? ["Description", "Additional information", "Size Guide"]
      : ["Description", "Additional information"];
  }, [hasSizeGuide]);

  const addItem = useCartStore((state) => state.addItem);
  const onAddToCart = () => {
    let hasError = false;
    if (variationAttrs.length > 0 && !size) {
      setOptionError(true);
      hasError = true;
    }
    if (availableColors.length > 0 && !color) {
      setColorError(true);
      hasError = true;
    }
    if (hasError) return;

    const cartEventId = generateEventId("cart");
    const resolvedProductSize = size || (product.sizes && product.sizes.length > 0 ? product.sizes[0] : "");
    const addedQty = addItem({
      productId: product.id,
      slug: product.slug,
      name: product.name,
      image: activeImg,
      price: pricing.current,
      size: resolvedProductSize,
      color: color || availableColors[0] || "",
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
    setTimeout(() => setAdded(false), 2400);
  };

  return (
    <div className="min-h-screen bg-[#530911] text-white">
      {/* Main product grid */}
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-10 xl:gap-14 items-start">

          {/* LEFT: Image Gallery with In-Place Hover Zoom & Instant Switching */}
          <div className="flex flex-col w-full lg:sticky lg:top-24 lg:self-start">
            {/* Main Image Container — a mouse click/tap opens the lightbox.
                It has no button role because it holds real buttons (arrows,
                enlarge); keyboard and screen-reader users use the "Enlarge
                image" button inside, so controls are never nested. */}
            <div
              onClick={() => {
                if (!isSwiping.current) {
                  openLightbox(activeImage);
                }
              }}
              className="group relative w-full aspect-[4/5] overflow-hidden bg-[#42070e] border border-[#E1B76F]/25 rounded-none cursor-zoom-in select-none shadow-md touch-pan-y"
              onMouseEnter={() => setIsZoomed(true)}
              onMouseLeave={() => setIsZoomed(false)}
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
                const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
                setZoomPos({ x, y });
              }}
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
            >
              {/* In-Place Zoomable Stacked Image Gallery */}
              <div
                className="relative w-full h-full"
                style={{
                  transformOrigin: `${zoomPos.x}% ${zoomPos.y}%`,
                  transform: isZoomed ? "scale(2.2)" : "scale(1)",
                  transition: isZoomed ? "transform 0.05s ease-out" : "transform 0.25s ease-in-out",
                  willChange: "transform, transform-origin",
                }}
              >
                {images.map((img, i) => {
                  const isCurrent = activeImage === i;
                  // Mount active and immediate neighbor images only to optimize memory and initial payload
                  const shouldRender = isCurrent || Math.abs(activeImage - i) <= 1;
                  if (!shouldRender && i !== 0) return null;

                  const resolvedSrc = resolveImageSrc(img.src);
                  return (
                    <div
                      key={img.id ?? i}
                      className={`absolute inset-0 transition-opacity duration-200 ease-in-out ${
                        isCurrent
                          ? "opacity-100 z-10 pointer-events-auto"
                          : "opacity-0 z-0 pointer-events-none"
                      }`}
                    >
                      <Image
                        src={resolvedSrc}
                        alt={img.alt || `${product.name} - View ${i + 1}`}
                        fill
                        sizes="(max-width: 1024px) 100vw, 50vw"
                        className="object-cover pointer-events-none select-none"
                        priority={i === 0}
                        loading={i === 0 ? undefined : "lazy"}
                        onError={() => markImageFailed(img.src)}
                      />
                    </div>
                  );
                })}
              </div>

              {/* Prev / Next Chevrons on Main Image */}
              {images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsZoomed(false);
                      setActiveImage((prev) => (prev > 0 ? prev - 1 : images.length - 1));
                    }}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 z-20 flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full bg-[#530911]/85 text-white/90 border border-[#E1B76F]/35 shadow-md opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity hover:bg-[#530911] hover:text-white hover:scale-105 cursor-pointer backdrop-blur-xs"
                    aria-label="Previous product image"
                  >
                    <ChevronLeft className="h-4 w-4 sm:h-5 sm:w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsZoomed(false);
                      setActiveImage((prev) => (prev < images.length - 1 ? prev + 1 : 0));
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 z-20 flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full bg-[#530911]/85 text-white/90 border border-[#E1B76F]/35 shadow-md opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity hover:bg-[#530911] hover:text-white hover:scale-105 cursor-pointer backdrop-blur-xs"
                    aria-label="Next product image"
                  >
                    <ChevronRight className="h-4 w-4 sm:h-5 sm:w-5" />
                  </button>
                </>
              )}

              {/* Out of stock label on the image */}
              {!stockInfo.inStock && (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-red-600 border-t border-red-300/60 py-2.5 text-center text-sm font-black uppercase tracking-widest text-white">
                  Out of Stock
                </div>
              )}

              {/* Badges (NEW & Sale) */}
              <div className="absolute left-3 top-3 z-10 pointer-events-none flex items-center gap-1.5 flex-wrap">
                {isNew && (
                  <span className="inline-flex items-center justify-center rounded-full bg-[#E1B76F] text-[#3d060b] px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider shadow border border-[#fff5db]/50">
                    NEW
                  </span>
                )}
                {pricing.hasSale && (
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#530911] text-[9px] font-black uppercase text-white border border-[#E1B76F]/40 shadow-sm">
                    Sale!
                  </span>
                )}
              </div>

              {/* Top-Right Circular Zoom Trigger Button */}
              <button
                type="button"
                onClick={() => openLightbox(activeImage)}
                className="absolute right-3.5 top-3.5 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-[#530911] text-white border border-[#E1B76F]/40 shadow-[0_2px_8px_rgba(0,0,0,0.3)] hover:text-white hover:scale-105 transition cursor-pointer"
                title="Click to enlarge"
                aria-label="Enlarge image"
              >
                <Search className="h-4 w-4 stroke-[2]" />
              </button>
            </div>

            {/* Thumbnails */}
            {images.length > 1 && (
              <div className="grid grid-cols-4 gap-2.5 sm:gap-3 mt-3 sm:mt-4">
                {images.map((img, i) => {
                  const thumbSrc = resolveImageSrc(img.src);
                  return (
                    <button
                      key={img.id ?? i}
                      type="button"
                      onClick={() => {
                        setIsZoomed(false);
                        setActiveImage(i);
                      }}
                      className={`relative aspect-[4/5] w-full overflow-hidden bg-[#42070e] transition-all cursor-pointer ${
                        activeImage === i
                          ? "border-2 border-[#E1B76F] opacity-100 ring-2 ring-[#E1B76F]/30 shadow-xs"
                          : "border border-stone-800/60 hover:border-[#E1B76F]/50"
                      }`}
                    >
                      <Image
                        src={thumbSrc}
                        alt={img.alt || `${product.name} Thumbnail ${i + 1}`}
                        fill
                        sizes="(min-width: 1024px) 200px, 25vw"
                        className="object-cover"
                        loading={i < 4 ? "eager" : "lazy"}
                        onError={() => markImageFailed(img.src)}
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* RIGHT: Product Info */}
          <div className="flex flex-col">

            {/* Breadcrumb */}
            <nav className="text-[13px] text-white/70 font-normal leading-relaxed mb-2.5 flex flex-wrap items-center gap-1.5">
              <Link href="/" className="hover:text-white transition">Home</Link>
              <span>/</span>
              {product.categories.map((c) => (
                <span key={c.id} className="flex items-center gap-1.5">
                  <Link href={categoryHref(c.slug)} className="hover:text-white transition">
                    {c.name}
                  </Link>
                  <span>/</span>
                </span>
              ))}
              <span className="text-white font-medium line-clamp-1">{product.name}</span>
            </nav>

            {/* Product Title */}
            <h1 className="text-2xl sm:text-[28px] lg:text-[30px] font-normal text-white leading-snug mb-2 tracking-tight">
              {product.name}
            </h1>

            {/* Price */}
            <div className="text-2xl sm:text-[26px] font-bold text-[#E1B76F] mb-3 flex items-baseline gap-2.5">
              <span>Tk{pricing.current.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              {pricing.hasSale && (
                <>
                  <span className="text-[16px] text-white/60 font-normal line-through">
                    Tk{pricing.regular.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                  <span className="text-[12px] font-bold text-white bg-[#42070e] px-2 py-0.5 rounded border border-[#E1B76F]/30">
                    -{discountPct}%
                  </span>
                </>
              )}
            </div>

            {/* Stock status */}
            <div className="mb-5">
              <StockBadge stock={stockInfo} />
            </div>

            {/* Shipping Delivery Reassurance Pill */}
            <div className="inline-flex items-center gap-2 rounded-lg bg-[#42070e] px-3.5 py-1.5 text-xs text-white mb-4 border border-[#E1B76F]/25 max-w-fit shadow-xs">
              <Truck className="h-4 w-4 text-white shrink-0" />
              <span>
                Order now & get it in <strong className="text-white font-bold">1–3 Days</strong> inside BD • <strong className="text-white font-bold">5–7 Days</strong> Intl.
              </span>
            </div>

            {/* Short Description */}
            {product.short_description ? (
              <div className="text-[14px] leading-relaxed text-white/90 mb-4">
                <RichText html={product.short_description} />
              </div>
            ) : product.description ? (
              <div className="text-[14px] leading-relaxed text-white/90 mb-4">
                <RichText html={product.description} />
              </div>
            ) : null}

            {/* Color Selection (when product has colors) */}
            {availableColors.length > 0 && (
              <div className="mt-4">
                <div className="flex items-center justify-between mb-2.5">
                  <div className="flex items-center gap-2">
                    <label className="text-[14px] font-bold text-white tracking-wide">
                      Select Color:
                    </label>
                    {color ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#E1B76F] text-[#530911] font-black text-xs shadow-xs">
                        <span
                          className="h-2.5 w-2.5 rounded-full border border-black/30 shrink-0"
                          style={{
                            backgroundColor: resolveColorStyle(color).bg,
                          }}
                        />
                        <Check className="h-3 w-3" /> {getColorDisplayName(color)}
                      </span>
                    ) : (
                      <span className="text-white/60 text-xs font-normal">(Please choose)</span>
                    )}
                  </div>
                </div>

                {/* Instant Color Pill Buttons */}
                <div className="flex flex-wrap gap-2.5 mb-2" role="radiogroup" aria-label="Choose color">
                  {availableColors.map((col) => {
                    const isSelected = color === col;
                    const style = resolveColorStyle(col);
                    const displayName = getColorDisplayName(col);
                    return (
                      <button
                        key={col}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        aria-label={`Color ${displayName}`}
                        data-nosnippet="true"
                        data-meta-ignore="true"
                        data-fb-ignore="true"
                        onClick={() => {
                          setColor(col);
                          setColorError(false);
                        }}
                        className={`flex min-h-[44px] items-center gap-2.5 px-4 rounded-xl border text-[13px] font-bold tracking-wide transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E1B76F] focus-visible:ring-offset-2 focus-visible:ring-offset-[#530911] ${
                          isSelected
                            ? "border-2 border-[#E1B76F] bg-[#E1B76F] text-[#530911] font-black shadow-lg shadow-[#E1B76F]/20 scale-105"
                            : "border-[#E1B76F]/30 bg-[#42070e] text-white/90 font-bold hover:border-[#E1B76F] hover:bg-[#530911] hover:text-[#E1B76F]"
                        }`}
                      >
                        <span
                          className={`h-4 w-4 rounded-full border shrink-0 transition-transform ${
                            isSelected ? "border-[#530911]/40 scale-110 shadow-sm" : style.isLight ? "border-stone-400" : "border-white/40"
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

                {colorError && !color && (
                  <p className="mt-1 text-xs text-red-400 font-medium">Please choose a color to continue</p>
                )}
                {color && (
                  <button
                    type="button"
                    onClick={() => setColor("")}
                    className="mt-1.5 block text-xs text-[#E1B76F]/70 hover:text-white underline underline-offset-2 transition cursor-pointer"
                  >
                    Clear color
                  </button>
                )}
              </div>
            )}

            {/* Variation Attribute Selection (Size & Selectable Options) */}
            {variationAttrs.length > 0 && (
              <div className="space-y-4">
                {variationAttrs.map((attr) => {
                  const isSize = attr.name.toLowerCase() === "size" || attr.name.toLowerCase() === "sizes";
                  return (
                    <div key={attr.name} className="mt-4">
                      <div className="flex items-center justify-between mb-2.5">
                        <div className="flex items-center gap-2">
                          <label className="text-[14px] font-bold text-white tracking-wide">
                            {isSize ? "Select Size:" : attr.name}
                          </label>
                          {isSize && size ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#E1B76F] text-[#530911] font-black text-xs shadow-xs">
                              <Check className="h-3 w-3" /> {size}
                            </span>
                          ) : isSize ? (
                            <span className="text-white/60 text-xs font-normal">(Please choose)</span>
                          ) : null}
                        </div>
                        {isSize && hasSizeGuide && (
                          <button
                            type="button"
                            onClick={() => setSizeGuideOpen(true)}
                            className="inline-flex items-center gap-1.5 text-xs sm:text-[13px] font-bold text-[#E1B76F] hover:text-white underline underline-offset-4 decoration-[#E1B76F]/60 hover:decoration-white transition cursor-pointer rounded px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E1B76F]"
                            aria-label="Open size guide"
                          >
                            <Ruler className="h-4 w-4 text-[#E1B76F]" />
                            Size Guide
                          </button>
                        )}
                      </div>

                      {/* Instant Size Pill Buttons (Industry Standard) */}
                      {isSize && attr.options.length > 0 ? (
                        <div className="flex flex-wrap gap-2.5 mb-2" role="radiogroup" aria-label="Choose size">
                          {attr.options.map((opt) => {
                            const isSelected = size === opt;
                            return (
                              <button
                                key={opt}
                                type="button"
                                role="radio"
                                aria-checked={isSelected}
                                aria-label={`Size ${opt}`}
                                data-nosnippet="true"
                                data-meta-ignore="true"
                                data-fb-ignore="true"
                                onClick={() => {
                                  setSize(opt);
                                  setOptionError(false);
                                }}
                                className={`flex min-h-[44px] min-w-[50px] items-center justify-center px-4 rounded-xl border text-[13px] font-bold tracking-wide transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E1B76F] focus-visible:ring-offset-2 focus-visible:ring-offset-[#530911] ${
                                  isSelected
                                    ? "border-2 border-[#E1B76F] bg-[#E1B76F] text-[#530911] font-black shadow-lg shadow-[#E1B76F]/20 scale-105"
                                    : "border-[#E1B76F]/30 bg-[#42070e] text-white/90 font-bold hover:border-[#E1B76F] hover:bg-[#530911] hover:text-[#E1B76F]"
                                }`}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        /* Dropdown Selector for non-size attributes */
                        <div className="relative max-w-[340px]">
                          <select
                            value={size}
                            onChange={(e) => {
                              setSize(e.target.value);
                              setOptionError(false);
                            }}
                            className={`w-full appearance-none rounded border bg-[#2d0302] px-3.5 py-2.5 pr-10 text-[14px] text-white outline-none transition cursor-pointer ${
                              optionError && !size
                                ? "border-red-500 ring-1 ring-red-500"
                                : "border-[#E1B76F]/40 focus:border-[#E1B76F]"
                            }`}
                          >
                            <option value="" className="bg-[#2d0302] text-white">Choose an option</option>
                            {attr.options.map((opt) => (
                              <option key={opt} value={opt} className="bg-[#2d0302] text-white">
                                {opt}
                              </option>
                            ))}
                          </select>
                          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-white" />
                        </div>
                      )}

                      {optionError && !size && (
                        <p className="mt-1 text-xs text-red-400 font-medium">Please choose a size to continue</p>
                      )}
                      {size && (
                        <button
                          type="button"
                          onClick={() => setSize("")}
                          className="mt-1.5 block text-xs text-[#E1B76F]/70 hover:text-white underline underline-offset-2 transition cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="my-5 border-t border-[#E1B76F]/20" />

            {/* Quantity & Add to Cart */}
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-3.5">
              <QuantitySelector
                value={quantity}
                onChange={(q) => {
                  setQuantity(q);
                  setStockWarning(null);
                }}
                min={1}
                max={stockInfo.maxQty}
                limitMessage={`Only ${stockInfo.maxQty} available in stock`}
                disabled={product.stock_status !== "instock"}
                size="default"
                ariaLabel={`Quantity for ${product.name}`}
              />

              <button
                type="button"
                onClick={onAddToCart}
                disabled={product.stock_status !== "instock"}
                className="h-11 flex-1 sm:flex-initial inline-flex items-center justify-center gap-2.5 rounded-lg bg-[#530911] border border-[#E1B76F]/40 px-8 text-sm font-bold tracking-wider uppercase text-white transition-all duration-200 hover:bg-[#680c16] hover:border-[#E1B76F] hover:shadow-[0_0_15px_rgba(225,183,111,0.2)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 shadow-sm"
              >
                {added ? (
                  <>
                    <Check className="h-4 w-4 text-[#E1B76F]" />
                    <span>Added to cart</span>
                  </>
                ) : (
                  <>
                    <ShoppingBag className="h-4 w-4 text-[#E1B76F]" />
                    <span>Add to cart</span>
                  </>
                )}
              </button>
            </div>

            {stockWarning && (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-red-400/60 bg-red-600/20 px-3 py-2 text-[13px] font-semibold text-red-200"
              >
                {stockWarning}
              </p>
            )}

            <div className="my-5 border-t border-[#E1B76F]/20" />

            {/* Product Meta: SKU & Category */}
            <div className="flex flex-wrap items-center gap-6 text-[13px] text-white">
              {product.sku && (
                <div>
                  <span className="text-white/70">SKU:</span>{" "}
                  <span className="font-normal text-white">{product.sku}</span>
                </div>
              )}
              {product.categories.length > 0 && (
                <div>
                  <span className="text-white/70">{product.categories.length > 1 ? "Categories:" : "Category:"}</span>{" "}
                  <span className="font-normal text-white">
                    {product.categories.map((c, i) => (
                      <span key={c.id}>
                        <Link href={categoryHref(c.slug)} className="hover:text-white transition">
                          {c.name}
                        </Link>
                        {i < product.categories.length - 1 && ", "}
                      </span>
                    ))}
                  </span>
                </div>
              )}
            </div>

            {/* Share Strip */}
            <div className="border-t border-[#E1B76F]/20 mt-5 pt-4">
              <ProductShareStrip title={product.name} />
            </div>
          </div>
        </div>

        {/* ── Tabbed Panel ─────────────────────────────── */}
        <div className="mt-14 border-t border-[#E1B76F]/20">
          {/* Tab bar */}
          <div className="flex gap-8 border-b border-[#E1B76F]/20 overflow-x-auto">
            {tabs.map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`relative shrink-0 py-3 text-[15px] transition whitespace-nowrap ${
                  activeTab === tab
                    ? "font-bold text-white border-t-2 border-[#E1B76F] -mt-[1px]"
                    : "font-normal text-white/70 hover:text-white border-t-2 border-transparent -mt-[1px]"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          {/* Tab content */}
          <div className="pt-6">
            {/* DESCRIPTION */}
            {activeTab === "Description" && (
              <div className="max-w-4xl text-white/90 leading-relaxed text-[15px]">
                {product.description ? (
                  <RichText html={product.description} />
                ) : (
                  <p className="text-white/70 text-sm">No description available.</p>
                )}
              </div>
            )}

            {/* ADDITIONAL INFORMATION */}
            {activeTab === "Additional information" && (
              <div className="max-w-4xl">
                <table className="w-full border-collapse border border-[#E1B76F]/25 text-sm">
                  <tbody>
                    <tr className="border-b border-[#E1B76F]/20">
                      <th className="w-44 sm:w-56 p-3 sm:p-4 text-left font-normal sm:font-medium text-white border-r border-[#E1B76F]/20 bg-[#42070e]">
                        Weight
                      </th>
                      <td className="p-3 sm:p-4 text-white/90 bg-[#2d0302]">
                        {product.weight ? `${product.weight} kg` : "N/A"}
                      </td>
                    </tr>
                    {product.attributes && product.attributes.length > 0 ? (
                      product.attributes.map((attr) => (
                        <tr key={attr.id || attr.name} className="border-b border-[#E1B76F]/20 last:border-b-0">
                          <th className="w-44 sm:w-56 p-3 sm:p-4 text-left font-normal sm:font-medium text-white border-r border-[#E1B76F]/20 bg-[#42070e]">
                            {attr.name}
                          </th>
                          <td className="p-3 sm:p-4 text-white/90 bg-[#2d0302]">
                            {attr.options.join(", ")}
                          </td>
                        </tr>
                      ))
                    ) : product.sizes && product.sizes.length > 0 ? (
                      <tr className="border-b border-[#E1B76F]/20 last:border-b-0">
                        <th className="w-44 sm:w-56 p-3 sm:p-4 text-left font-normal sm:font-medium text-white border-r border-[#E1B76F]/20 bg-[#42070e]">
                          Size
                        </th>
                        <td className="p-3 sm:p-4 text-white/90 bg-[#2d0302]">
                          {product.sizes.join(", ")}
                        </td>
                      </tr>
                    ) : null}
                    {product.colors && product.colors.length > 0 && !product.attributes?.some(a => a.name.toLowerCase() === "color" || a.name.toLowerCase() === "colors") && (
                      <tr className="border-b border-[#E1B76F]/20 last:border-b-0">
                        <th className="w-44 sm:w-56 p-3 sm:p-4 text-left font-normal sm:font-medium text-white border-r border-[#E1B76F]/20 bg-[#42070e]">
                          Color
                        </th>
                        <td className="p-3 sm:p-4 text-white/90 bg-[#2d0302]">
                          {product.colors.join(", ")}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* SIZE GUIDE (Exact Match to Image 2) */}
            {activeTab === "Size Guide" && (
              <div className="max-w-4xl">
                <ReadyToWearSizeGuideContent
                  product={product}
                  selectedSize={size}
                  onSelectSize={(newSize) => {
                    setSize(newSize);
                    setOptionError(false);
                  }}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Sticky Bottom Action Bar ── */}
      {showStickyBar && (
        <div className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#E1B76F]/30 bg-[#42070e] text-white shadow-[0px_-2px_16px_rgba(0,0,0,0.5)] animate-in slide-in-from-bottom-2 duration-300">
          <div className="mx-auto max-w-[1240px] px-4 sm:px-6 lg:px-8 min-h-[58px] sm:min-h-[64px] py-2 flex items-center justify-between gap-3 sm:gap-4">
            {/* Left: Thumbnail + Product Title */}
            <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
              <div className="relative h-10 w-10 sm:h-12 sm:w-12 shrink-0 overflow-hidden bg-[#2d0302] border border-[#E1B76F]/20">
                <Image
                  src={activeImg}
                  alt={product.name}
                  fill
                  sizes="(max-width: 640px) 40px, 48px"
                  className="object-cover"
                  onError={() => markImageFailed(rawActiveImg)}
                />
              </div>
              <span className="truncate text-[13px] sm:text-[15px] font-normal text-white/90 leading-normal min-w-0">
                {product.name}
              </span>
            </div>

            {/* Right: Price + Action Button */}
            <div className="flex items-center gap-3 sm:gap-5 shrink-0">
              <span className="font-bold text-[14px] sm:text-[15px] text-[#E1B76F] whitespace-nowrap">
                Tk{pricing.current.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
              <button
                type="button"
                onClick={() => {
                  const needsSize = variationAttrs.length > 0 && !size;
                  const needsColor = availableColors.length > 0 && !color;
                  if (needsSize || needsColor) {
                    window.scrollTo({ top: 400, behavior: "smooth" });
                    if (needsSize) setOptionError(true);
                    if (needsColor) setColorError(true);
                    return;
                  }
                  onAddToCart();
                }}
                disabled={product.stock_status !== "instock"}
                className={`rounded-full px-5 sm:px-7 py-2 sm:py-2.5 text-xs sm:text-[14px] font-bold transition shadow-sm whitespace-nowrap ${
                  added
                    ? "bg-[#E1B76F] text-[#530911]"
                    : "bg-[#530911] border border-[#E1B76F]/40 text-white hover:bg-[#680c16] hover:border-[#E1B76F]"
                } disabled:opacity-50 disabled:cursor-not-allowed`}
              >
                {added
                  ? "Added to cart"
                  : (variationAttrs.length === 0 || size) && (availableColors.length === 0 || color)
                  ? "Add to cart"
                  : "Select options"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── PhotoSwipe Style Lightbox Modal ── */}
      <ProductImageLightbox
        isOpen={lightboxOpen}
        initialIndex={lightboxIndex}
        images={images}
        productName={product.name}
        resolveImageSrc={resolveImageSrc}
        markImageFailed={markImageFailed}
        onClose={() => setLightboxOpen(false)}
      />

      {/* ── Ready-to-Wear Size Guide Modal ── */}
      <ReadyToWearSizeGuideModal
        isOpen={sizeGuideOpen}
        onClose={() => setSizeGuideOpen(false)}
        product={product}
        selectedSize={size}
        onSelectSize={(newSize) => {
          setSize(newSize);
          setOptionError(false);
        }}
      />
    </div>
  );
}
