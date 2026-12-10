"use client";

import { motion } from "framer-motion";
import type { PropsWithChildren } from "react";

export function PageTransition({ children }: PropsWithChildren) {
  return (
    <motion.div
      // Never start at opacity 0 and never offset downward: server-rendered content must be
      // visible, in place, before hydration (SEO, LCP, no-JS). A y offset here pushed the hero
      // 12px below the navbar on load, showing a gap that closed a moment later.
      initial={{ opacity: 1, y: 0 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="relative"
      style={{ position: "relative" }}
    >
      {children}
    </motion.div>
  );
}
