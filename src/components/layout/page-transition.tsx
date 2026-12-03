"use client";

import { motion } from "framer-motion";
import type { PropsWithChildren } from "react";

export function PageTransition({ children }: PropsWithChildren) {
  return (
    <motion.div
      // Never start at opacity 0: server-rendered content must be visible before hydration
      // (SEO, LCP, no-JS) — only a small slide-in is animated.
      initial={{ opacity: 1, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="relative"
      style={{ position: "relative" }}
    >
      {children}
    </motion.div>
  );
}
