"use client";

import { useReducedMotion } from "framer-motion";
import { useMounted } from "@/hooks/use-mounted";

/**
 * The visitor's "reduce motion" setting, but hydration-safe.
 *
 * framer-motion's useReducedMotion() is null on the server and true/false in
 * the browser. Components that render different markup when it is true then
 * differ between server HTML and the first client render, so React throws a
 * hydration mismatch for every visitor with reduced motion turned on.
 * This returns false until hydration is done, then the real setting.
 */
export function useReducedMotionSafe(): boolean {
  const reduce = useReducedMotion();
  const mounted = useMounted();
  return mounted && reduce === true;
}
