import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (file) => fs.readFileSync(file, "utf8");

test("short category URLs are Route Handlers that send a real 308 or 404", () => {
  for (const dir of ["src/app/[category]", "src/app/[category]/[subcategory]"]) {
    // A page here would stream 200 first, turning redirect() into a <meta refresh>
    // and unknown paths such as /adminer.php into soft 404s.
    for (const file of ["page.tsx", "loading.tsx", "error.tsx"]) {
      assert.ok(!fs.existsSync(`${dir}/${file}`), `${dir}/${file} must not come back`);
    }
    const route = read(`${dir}/route.ts`);
    assert.match(route, /export async function GET/);
    assert.match(route, /status: 308/);
    assert.match(route, /return storefrontNotFoundResponse\(\)/, "unknown slugs get a real 404 page");
  }
});

test("product page links categories straight to their canonical URL", () => {
  const view = read("src/components/product/product-details-view.tsx");
  assert.doesNotMatch(view, /href=\{`\/\$\{c\.slug\}`\}/, "no short /<slug> links");
  assert.doesNotMatch(view, /href=\{`\/product-category\/\$\{c\.slug\}`\}/, "no partial /product-category/<slug> links");
  assert.match(view, /href=\{categoryHref\(c\.slug\)\}/);
  assert.match(read("src/app/products/[slug]/page.tsx"), /categoryHrefs=\{categoryHrefs\}/);
});

test("password forms post, so credentials never land in the URL", () => {
  for (const file of [
    "src/app/login/page.tsx",
    "src/app/my-account/reset-password/page.tsx",
    "src/components/account/account-auth-portal.tsx",
    "src/components/account/account-security-panel.tsx",
    "src/components/checkout/auth-modal.tsx",
  ]) {
    const forms = read(file).match(/<form\b[^>]*>/g) ?? [];
    assert.ok(forms.length > 0, `${file} still has its form`);
    for (const form of forms) assert.match(form, /method="post"/, `${file}: ${form}`);
  }
});

test("contact form submits to WhatsApp with a real submit button", () => {
  assert.match(read("src/app/contact/page.tsx"), /<ContactWhatsAppForm \/>/);
  const form = read("src/components/contact/contact-whatsapp-form.tsx");
  assert.match(form, /onSubmit=\{handleSubmit\}/);
  assert.match(form, /type="submit"/);
  assert.match(form, /buildContactWhatsAppUrl/);
  for (const id of ["contact-name", "contact-phone", "contact-email", "contact-message"]) {
    assert.match(form, new RegExp(`htmlFor="${id}"`), `label for ${id}`);
  }
});

test("a11y: price inputs and carousel arrows have names; image box holds no nested buttons", () => {
  const shell = read("src/components/product/products-shell.tsx");
  assert.match(shell, /aria-label="Minimum price"/);
  assert.match(shell, /aria-label="Maximum price"/);

  const section = read("src/components/sections/product-section.tsx");
  assert.match(section, /aria-label="Scroll products left"/);
  assert.match(section, /aria-label="Scroll products right"/);

  const view = read("src/components/product/product-details-view.tsx");
  assert.doesNotMatch(view, /role="button"/, "main image box must not be a button around other buttons");
  assert.match(view, /aria-label="Enlarge image"/, "keyboard users keep the enlarge button");
  assert.doesNotMatch(view, /text-white\/50/, "small helper text needs 4.5:1 contrast");
});

test("motion components read reduced motion only after hydration (no SSR mismatch)", () => {
  const hook = read("src/components/motion/use-reduced-motion-safe.ts");
  assert.match(hook, /useMounted\(\)/);
  assert.match(hook, /mounted && reduce === true/);
  for (const file of [
    "src/components/motion/parallax.tsx",
    "src/components/motion/reveal.tsx",
    "src/components/motion/split-text.tsx",
  ]) {
    const src = read(file);
    assert.doesNotMatch(src, /useReducedMotion\(\)/, `${file}: use useReducedMotionSafe()`);
    assert.match(src, /useReducedMotionSafe\(\)/, file);
  }
});

test("ProductSection renders no empty heading when the page gives its own", () => {
  assert.match(read("src/components/sections/product-section.tsx"), /\{!title \? null : !subtitle \?/);
});
