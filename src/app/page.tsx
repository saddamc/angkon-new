import Link from "next/link";
import Image from "next/image";
import { serializeJsonLd } from "@/lib/seo/json-ld";
import { getDbProducts, getAllDbProducts } from "@/server/products/catalog-cache";
import { getDbCategories } from "@/server/categories/catalog-cache";
import type { WooProduct, WooCategory } from "@/types/product";
import { ProductCard } from "@/components/product/product-card";
import { FloatingCartButton } from "@/components/home/floating-cart-button";
import { getCategoryImage } from "@/lib/storefront/category-images";
import REAL_CATEGORIES from "@/data/real-categories.json";
import { Reveal, Stagger, StaggerItem } from "@/components/motion/reveal";
import { SplitLines } from "@/components/motion/split-text";
import { Marquee } from "@/components/motion/marquee";

const TICKER_ITEMS = [
  "ANGKON — House of Modern Heritage",
  "Premium 3-Piece Embroidered Suits",
  "Luxury Festive & Ethnic Wear",
  "Cash on Delivery · All 64 Districts",
  "Secure Payments via SSLCOMMERZ",
];

// 5-minute Incremental Static Regeneration (sub-50ms instant initial page loads)
export const revalidate = 300;

const EXCLUDED_GRID_SLUGS = new Set(["uncategorized", "kids", "unisex"]);

function filterHomepageCategories(cats: WooCategory[]): WooCategory[] {
  const seen = new Set<string>();
  return cats
    .filter((c) => (!c.parent || c.parent === 0) && !EXCLUDED_GRID_SLUGS.has((c.slug || "").toLowerCase()))
    .filter((c) => {
      const key = (c.slug || "").toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => (a.menu_order ?? 0) - (b.menu_order ?? 0));
}

export default async function HomePage() {
  const [dbCats, dbProducts] = await Promise.all([
    getDbCategories().catch(() => REAL_CATEGORIES as unknown as WooCategory[]),
    getDbProducts({ perPage: 24 }).catch(() => getAllDbProducts()),
  ]);

  const categories = filterHomepageCategories(
    dbCats && dbCats.length > 0 ? dbCats : (REAL_CATEGORIES as unknown as WooCategory[])
  );
  const products: WooProduct[] = Array.isArray(dbProducts) && dbProducts.length > 0 ? dbProducts : [];

  // Dynamically pair categories into 2-column banner cards matching Admin Panel order
  const bannerPairs: Array<Array<{ title: string; href: string; image: string; alt: string }>> = [];
  for (let i = 0; i < categories.length; i += 2) {
    const pair = [
      {
        title: categories[i].name,
        href: `/product-category/${categories[i].slug}`,
        image: getCategoryImage(categories[i]),
        alt: `${categories[i].name} Collection`,
      },
    ];
    if (i + 1 < categories.length) {
      pair.push({
        title: categories[i + 1].name,
        href: `/product-category/${categories[i + 1].slug}`,
        image: getCategoryImage(categories[i + 1]),
        alt: `${categories[i + 1].name} Collection`,
      });
    }
    bannerPairs.push(pair);
  }

  const organizationSchema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": "https://www.angkon.net/#organization",
        "name": "ANGKON",
        "alternateName": "ANGKON — House of Modern Heritage",
        "url": "https://www.angkon.net",
        "logo": "https://www.angkon.net/logo.jpeg",
        "description":
          "Premium women's clothing and designer ethnic wear brand in Bangladesh. Specializing in authentic 3-piece embroidered suits, luxury festive wear, and modern heritage fashion.",
        "address": {
          "@type": "PostalAddress",
          "streetAddress": "H-93, (Ground floor), Road: 2, Block-A, Niketan",
          "addressLocality": "Gulshan, Dhaka",
          "postalCode": "1212",
          "addressCountry": "BD",
        },
        "contactPoint": {
          "@type": "ContactPoint",
          "telephone": "+8801711000000",
          "contactType": "customer service",
          "areaServed": "BD",
          "availableLanguage": ["en", "bn"],
        },
        "sameAs": [
          "https://www.facebook.com/angkon.oficiall",
          "https://www.instagram.com/angkon.officialll",
        ],
      },
      {
        "@type": "WebSite",
        "@id": "https://www.angkon.net/#website",
        "url": "https://www.angkon.net",
        "name": "ANGKON",
        "publisher": { "@id": "https://www.angkon.net/#organization" },
        "potentialAction": {
          "@type": "SearchAction",
          "target": "https://www.angkon.net/search?q={search_term_string}",
          "query-input": "required name=search_term_string",
        },
      },
    ],
  };

  return (
    <div className="min-h-screen bg-[#530911] text-white">
      {/* Search Engine Organization & WebSite JSON-LD.
          React 19 treats <script> as a raw-text element, so a plain child is
          emitted verbatim — no dangerouslySetInnerHTML needed. */}
      <script type="application/ld+json">{serializeJsonLd(organizationSchema)}</script>

      {/* Floating cart shortcut */}
      <FloatingCartButton />

      {/* ── 1. Top Hero Banner (ANGKON House of Modern Heritage - Full Width Edge to Edge) ── */}
      <section className="w-full overflow-hidden">
        <h1 className="sr-only">
          ANGKON — Premium Women&apos;s Clothing &amp; Designer Ethnic Wear in Bangladesh
        </h1>
        <Link
          href="/products"
          className="ag-grain group block w-full overflow-hidden bg-[#42070e]"
        >
          <Image
            src="/banners/HERO1.webp"
            alt="ANGKON — House of Modern Heritage | Premium Women's Clothing & Designer Ethnic Wear in Bangladesh"
            width={1920}
            height={917}
            priority
            loading="eager"
            quality={95}
            sizes="100vw"
            className="ag-kenburns w-full h-auto block [image-rendering:-webkit-optimize-contrast]"
          />
        </Link>
      </section>

      {/* ── Brand ticker (infinite marquee, pauses on hover) ── */}
      <section
        aria-label="ANGKON brand highlights"
        className="w-full border-y border-[#E1B76F]/25 bg-[#42070e] py-2.5 sm:py-3"
      >
        <Marquee duration={38}>
          {TICKER_ITEMS.map((item) => (
            <span
              key={item}
              className="mx-6 sm:mx-10 inline-flex items-center gap-6 sm:gap-10 whitespace-nowrap font-heading text-[11px] sm:text-xs font-semibold uppercase tracking-[0.28em] text-[#E1B76F]"
            >
              {item}
              <span aria-hidden="true" className="text-[#E1B76F]/50">✦</span>
            </span>
          ))}
        </Marquee>
      </section>

      {/* ── 2. Pairs of 2-Column Banner Cards (Full Width Grid Edge to Edge - Dynamic from Admin Panel) ── */}
      <section className="w-full px-2 sm:px-3 md:px-4 py-3 sm:py-4 space-y-2 sm:space-y-3">
        {bannerPairs.map((pair, pIdx) => (
          <Reveal
            key={pIdx}
            delay={pIdx === 0 ? 0 : 0.05}
            className={`grid gap-2 sm:gap-3 ${
              pair.length === 1 ? "grid-cols-1" : "grid-cols-1 md:grid-cols-2"
            }`}
          >
            {pair.map((item) => {
              const hasBakedText = typeof item.image === "string" && item.image.startsWith("/banners/");
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="group relative block w-full aspect-[1700/700] overflow-hidden bg-[#42070e] border border-[#E1B76F]/15 shadow-sm transition hover:opacity-95"
                >
                  <Image
                    src={item.image}
                    alt={item.alt}
                    fill
                    priority={pIdx < 2}
                    sizes="(max-width: 768px) 100vw, 50vw"
                    className="object-cover object-center transition-transform duration-500 group-hover:scale-[1.02]"
                  />
                  {/* Dynamic Admin Upload Overlay */}
                  {!hasBakedText && (
                    <div className="absolute inset-0 flex items-center justify-start pl-6 sm:pl-10 md:pl-14 pointer-events-none z-10">
                      <span className="font-heading font-black text-xl sm:text-2xl md:text-3xl lg:text-4xl text-white uppercase tracking-[0.22em] drop-shadow-[0_4px_16px_rgba(0,0,0,0.95)] drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">
                        {item.title}
                      </span>
                    </div>
                  )}
                </Link>
              );
            })}
          </Reveal>
        ))}
      </section>

      {/* ── 3. Luxury Cash On Delivery Band (Full Width Edge to Edge) ── */}
      <section className="ag-grain w-full bg-[#3d070c] border-y border-[#E1B76F]/30 py-5 sm:py-7 text-center text-white my-2 sm:my-3 shadow-inner">
        <div className="w-full px-4 text-center">
          <span
            aria-hidden="true"
            className="ag-rule mx-auto mb-3 block h-px w-24 bg-[#E1B76F]/70"
            style={{ transformOrigin: "center" }}
          />
          <SplitLines
            as="h2"
            trigger="inView"
            lines={["Cash on Delivery", "in all 64 Districts"]}
            className="font-heading italic text-2xl sm:text-3xl md:text-4xl lg:text-5xl font-black text-white tracking-tight"
          />
          <span
            aria-hidden="true"
            className="ag-rule mx-auto mt-3 block h-px w-24 bg-[#E1B76F]/70"
            style={{ transformOrigin: "center" }}
          />
        </div>
      </section>

      {/* ── 4. Products: 8-Column WooCommerce Loop Grid (Full Width Edge to Edge) ── */}
      <section className="w-full px-2 sm:px-3 md:px-4 lg:px-6 py-6 sm:py-8">
        <Stagger
          gap={0.06}
          className="grid grid-cols-2 gap-x-3 sm:gap-x-4 md:gap-x-5 gap-y-8 sm:gap-y-10 sm:grid-cols-4 md:grid-cols-4 lg:grid-cols-8"
        >
          {products.slice(0, 16).map((product, index) => (
            <StaggerItem key={product.id}>
              <ProductCard product={product} eager={index < 8} />
            </StaggerItem>
          ))}
        </Stagger>
      </section>

      {/* ── 5. SSLCOMMERZ Payment Partner Strip ── */}
      <section className="w-full bg-[#3d070c] border-t border-[#E1B76F]/20 py-6 sm:py-8 md:py-10">
        <Reveal className="w-full max-w-[1440px] mx-auto px-4 sm:px-6">
          <div className="p-3 sm:p-4 rounded-xl bg-white/5 border border-[#E1B76F]/15">
            <Image
              src="/banners/sslcommerz.png"
              alt="Pay With SSLCOMMERZ — VISA, Mastercard, AMEX, bKash, Nagad, Rocket, DBBL Nexus, Upay"
              width={5011}
              height={587}
              sizes="(max-width: 1440px) 100vw, 1440px"
              className="w-full h-auto object-contain mx-auto brightness-95"
            />
          </div>
        </Reveal>
      </section>
    </div>
  );
}
