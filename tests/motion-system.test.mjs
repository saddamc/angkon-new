/**
 * Motion regression guard: animations must never hide server-rendered content
 * before hydration (SEO/LCP/no-JS) and must collapse under prefers-reduced-motion.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("motion: scroll reveals arm only after mount (no pre-hydration hiding)", () => {
  const reveal = read("src/components/motion/reveal.tsx");
  assert.ok(reveal.includes("initial={false}"), "Reveal/Stagger never start hidden in SSR");
  assert.ok(reveal.includes("setArmed(true)"), "hidden state is armed post-hydration only");
  assert.ok(reveal.includes("useReducedMotion"), "reduced motion is respected");
});

test("motion: line-mask headings keep full text in server HTML", () => {
  const split = read("src/components/motion/split-text.tsx");
  assert.ok(split.includes("initial={false}"), "SplitLines never hides lines pre-hydration");
  assert.ok(split.includes('trigger = "mount"') || split.includes('trigger?: "mount" | "inView"'), "supports mount + inView triggers");
  assert.ok(split.includes("useReducedMotion"), "reduced motion renders static lines");
  assert.ok(!split.includes("opacity: 0"), "masks translate only; text is never opacity-hidden");
});

test("motion: CSS ambient effects collapse under prefers-reduced-motion", () => {
  const css = read("src/app/globals.css");
  assert.ok(css.includes("@keyframes ag-marquee"), "marquee keyframes exist");
  assert.ok(css.includes("@keyframes ag-kenburns"), "kenburns keyframes exist");
  const reduceBlock = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
  assert.ok(reduceBlock.includes(".ag-marquee-track"), "marquee disabled for reduced motion");
  assert.ok(reduceBlock.includes(".ag-kenburns"), "kenburns disabled for reduced motion");
  assert.ok(reduceBlock.includes(".ag-rule"), "rule draw disabled for reduced motion");
  assert.ok(css.includes("animation: none !important"), "animations fully stopped");
});

test("motion: page transition stays inert to protect LCP", () => {
  const transition = read("src/components/layout/page-transition.tsx");
  assert.ok(transition.includes("initial={{ opacity: 1, y: 0 }}"), "no fade/slide on page load");
});

test("motion: scroll progress is mounted and reduced-motion safe", () => {
  const shell = read("src/components/layout/root-shell.tsx");
  assert.ok(shell.includes("<ScrollProgress />"), "progress bar mounted in storefront shell");
  const parallax = read("src/components/motion/parallax.tsx");
  assert.ok(parallax.includes("if (reduce) return null"), "progress bar hidden for reduced motion");
});

test("motion: homepage wires reveals without sacrificing the LCP hero", () => {
  const page = read("src/app/page.tsx");
  assert.ok(page.includes("ag-kenburns"), "hero drifts cinematically");
  assert.ok(page.includes("ag-grain"), "grain atmosphere on dark surfaces");
  assert.ok(!page.includes("<Marquee"), "home page has no scrolling brand ticker");
  assert.ok(page.includes("<Stagger"), "product grid staggers in");
  assert.ok(page.includes('trigger="inView"'), "COD heading reveals on scroll");
  assert.ok(page.includes("priority"), "hero image stays priority for LCP");
  assert.ok(page.includes('loading="eager"'), "hero image stays eager");
});
