import type { Metadata } from "next";
import { Poppins, Lato } from "next/font/google";
import "./globals.css";
import { RootShell } from "@/components/layout/root-shell";
import { getCategoryTree } from "@/server/categories/catalog-queries";
import { FacebookPixel } from "@/components/analytics/facebook-pixel";
import { toPublicPixelConfig } from "@/lib/meta/public-pixel-config";
import { getPixelSettings } from "@/server/meta/pixel/pixel-settings";
import { isProductionEnvironment } from "@/server/env/app-environment";
import { getPublicSiteUrl } from "@/lib/public-env";

const poppins = Poppins({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-poppins",
  display: "swap",
});

const lato = Lato({
  subsets: ["latin"],
  weight: ["300", "400", "700", "900"],
  variable: "--font-lato",
  display: "swap",
});

const siteUrl = getPublicSiteUrl("https://www.angkon.net");

export async function generateMetadata(): Promise<Metadata> {
  const pixelSettings = await getPixelSettings().catch(() => null);
  const domainToken = pixelSettings?.domainVerificationToken?.trim();

  return {
    metadataBase: new URL(siteUrl),
    title: {
      default: "ANGKON — Premium Women's Clothing & Designer Ethnic Wear in Bangladesh",
      template: "%s | ANGKON",
    },
    description:
      "ANGKON — House of Modern Heritage. Discover luxury women's clothing, 3-piece embroidered suits, and designer ethnic wear in Bangladesh. Safe Cash on Delivery nationwide. Showroom: Niketan, Gulshan, Dhaka.",
    icons: {
      icon: "/logo.jpeg",
      shortcut: "/logo.jpeg",
      apple: "/logo.jpeg",
    },
    // Default share picture. Pages that set their own openGraph replace this block;
    // the others get their own title and description filled in by Next.js.
    openGraph: {
      siteName: "Angkon — House of Modern Heritage",
      images: [
        { url: "/og-image.jpg", width: 1200, height: 630, alt: "ANGKON — women's designer ethnic wear" },
      ],
      locale: "en_US",
      type: "website",
    },
    verification: {
      other: domainToken
        ? {
            "facebook-domain-verification": [domainToken],
          }
        : undefined,
    },
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // A WooCommerce hiccup here shouldn't take down the whole site — degrade to
  // static nav links only rather than tripping the root error boundary.
  const [categoryTree, pixelSettings] = await Promise.all([
    getCategoryTree().catch(() => []),
    getPixelSettings().catch(() => null),
  ]);

  return (
    <html lang="en" className={`${poppins.variable} ${lato.variable}`}>
      <body className="font-sans antialiased text-white bg-[#530911]" suppressHydrationWarning>
        {/* Local copies (next dev) never load the pixel, so their visits never reach Meta. */}
        {isProductionEnvironment() && <FacebookPixel initialConfig={toPublicPixelConfig(pixelSettings)} />}
        <RootShell categoryTree={categoryTree}>{children}</RootShell>
      </body>
    </html>
  );
}
