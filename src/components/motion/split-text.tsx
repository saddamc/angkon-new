"use client";

import { motion, useInView } from "framer-motion";
import { useReducedMotionSafe } from "./use-reduced-motion-safe";
import { useEffect, useRef, useState } from "react";

const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Line-mask headline reveal. Lines rise out of an overflow-hidden clip.
 * - trigger="mount": animates on hydration (above-the-fold hero headings).
 * - trigger="inView": arms only after mount and reveals when scrolled to,
 *   so server HTML is never hidden pre-hydration (SEO/LCP/no-JS safe).
 */
export function SplitLines({
  lines,
  className = "",
  lineClassName = "",
  delay = 0.1,
  stagger = 0.12,
  trigger = "mount",
  as: Tag = "span",
}: {
  lines: string[];
  className?: string;
  lineClassName?: string;
  delay?: number;
  stagger?: number;
  trigger?: "mount" | "inView";
  as?: "h1" | "h2" | "h3" | "p" | "span";
}) {
  const reduce = useReducedMotionSafe();
  const ref = useRef<HTMLElement | null>(null);
  const inView = useInView(ref, { once: true, margin: "-10% 0px" });
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    setArmed(true);
  }, []);

  if (reduce) {
    return (
      <Tag className={className}>
        {lines.map((line, i) => (
          <span key={i} className={`block ${lineClassName}`}>
            {line}
          </span>
        ))}
      </Tag>
    );
  }

  const show = trigger === "mount" || !armed || inView;

  return (
    <Tag ref={ref as never} className={className}>
      {lines.map((line, i) => (
        <span key={i} className="block overflow-hidden pb-[0.1em] -mb-[0.1em]">
          <motion.span
            className={`block ${lineClassName}`}
            initial={false}
            animate={show ? { y: "0%" } : { y: "112%" }}
            transition={{ duration: 0.85, delay: show ? delay + i * stagger : 0, ease: EASE }}
          >
            {line}
          </motion.span>
        </span>
      ))}
    </Tag>
  );
}

/** Word-by-word rise for short statements. */
export function SplitWords({
  text,
  className = "",
  delay = 0.15,
  stagger = 0.05,
}: {
  text: string;
  className?: string;
  delay?: number;
  stagger?: number;
}) {
  const reduce = useReducedMotionSafe();
  const words = text.split(/\s+/).filter(Boolean);

  if (reduce) return <span className={className}>{text}</span>;

  return (
    <span className={className}>
      {words.map((word, i) => (
        <span key={i} className="inline-block overflow-hidden pb-[0.12em] -mb-[0.12em] align-bottom">
          <motion.span
            className="inline-block"
            initial={{ y: "110%" }}
            animate={{ y: "0%" }}
            transition={{ duration: 0.6, delay: delay + i * stagger, ease: EASE }}
          >
            {word}
          </motion.span>
          {i < words.length - 1 ? " " : ""}
        </span>
      ))}
    </span>
  );
}
