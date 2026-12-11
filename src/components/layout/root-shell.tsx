"use client";

import { usePathname } from "next/navigation";
import { Navbar } from "@/components/navigation/Navbar";
import { Footer } from "@/components/layout/footer";
import { WhatsAppButton } from "@/components/layout/whatsapp-button";
import { BackToTop } from "@/components/common/back-to-top";
import { FloatingCartButton } from "@/components/layout/floating-cart-button";
import { ScrollProgress } from "@/components/motion/parallax";
import type { CategoryNode } from "@/types/catalog";

export function RootShell({
  children,
  categoryTree,
}: {
  children: React.ReactNode;
  categoryTree: CategoryNode[];
}) {
  const pathname = usePathname();
  // Admin, auth, and focused checkout screens render without the storefront chrome.
  const isBareRoute =
    pathname.startsWith("/admin") || pathname === "/login" || pathname === "/checkout";

  if (isBareRoute) {
    return <>{children}</>;
  }

  return (
    <>
      <ScrollProgress />
      <Navbar categoryTree={categoryTree} />
      <main className="min-h-[70vh]">{children}</main>
      <Footer />
      <WhatsAppButton />
      <FloatingCartButton />
      <BackToTop />
    </>
  );
}
