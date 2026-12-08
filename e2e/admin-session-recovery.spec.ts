import crypto from "node:crypto";
import { test, expect, type BrowserContext, type Page } from "@playwright/test";

/**
 * Signing in again must not leave the admin bouncing back to /login.
 *
 * When a session ends while an admin page is open, <Link> prefetches are
 * answered with the proxy's redirect to /login, and the Next.js client router
 * remembers that for 5 minutes. Only a full page load forgets it.
 *
 * Needs a production build (`next dev` does not prefetch):
 *   npm run build && npm run start
 *   E2E_PRODUCTION_BUILD=1 E2E_BASE_URL=http://localhost:3000 npx playwright test admin-session-recovery
 * with the same JWT_SECRET as that server. No database is needed.
 */
test.skip(!process.env.E2E_PRODUCTION_BUILD, "needs a local production build");

function adminCookie(baseURL: string) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64");
  const now = Math.floor(Date.now() / 1000);
  const data = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
    sub: "e2e@example.test",
    name: "E2E",
    role: "superadmin",
    iat: now,
    exp: now + 600,
  })}`;
  const signature = crypto
    .createHmac("sha256", (process.env.JWT_SECRET || "").trim())
    .update(data)
    .digest("base64");
  return {
    name: "nb_admin_token",
    value: encodeURIComponent(`${data}.${signature}`),
    url: baseURL,
    httpOnly: true,
  };
}

/** Opens an admin page whose sidebar links are prefetched after the session has ended. */
async function openPageWhoseSessionEnded(page: Page, context: BrowserContext, baseURL: string) {
  // The account APIs need a database; the proxy and the client router do not.
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path !== "/api/admin/login") return route.fulfill({ json: {} });
    if (route.request().method() === "POST") {
      await context.addCookies([adminCookie(baseURL)]);
      return route.fulfill({ json: { ok: true } });
    }
    const signedIn = (await context.cookies()).length > 0;
    return route.fulfill({ status: signedIn ? 200 : 401, json: { authenticated: signedIn } });
  });
  // The dashboard document reads the database, so a full load of it is sent to a static admin page.
  await page.route("**/admin/dashboard", (route) =>
    route.request().resourceType() === "document"
      ? route.fulfill({ status: 302, headers: { location: "/admin/profile" } })
      : route.continue()
  );

  const scripts = /\/_next\/static\/.*\.js/;
  await context.addCookies([adminCookie(baseURL)]);
  await page.route(scripts, async (route) => {
    await context.clearCookies();
    await route.continue();
  });
  const ordersPrefetch = page.waitForResponse(
    (res) => new URL(res.url()).pathname === "/admin/orders" && res.status() === 307
  );
  await page.goto("/admin/profile");
  await ordersPrefetch;
  await page.waitForLoadState("networkidle");
  await page.unroute(scripts);
}

const ordersLink = (page: Page) => page.locator('aside nav a[href="/admin/orders"]');

test("Orders opens after signing in again with the password", async ({ page, context, baseURL }) => {
  await openPageWhoseSessionEnded(page, context, baseURL!);

  await ordersLink(page).click();
  await expect(page).toHaveURL(/\/login$/);

  await page.fill('input[autocomplete="username"]', "e2e");
  await page.fill('input[autocomplete="current-password"]', "not-checked-by-the-stub");
  await page.click('button[type="submit"]');

  await expect(page).not.toHaveURL(/\/login$/);
  await ordersLink(page).click();
  await expect(page).toHaveURL(/\/admin\/orders$/);
});

test("Orders opens after /login finds the session is valid again", async ({ page, context, baseURL }) => {
  await openPageWhoseSessionEnded(page, context, baseURL!);
  // Signed in again elsewhere, for example in another tab.
  await context.addCookies([adminCookie(baseURL!)]);

  // The first click still follows the remembered redirect; /login sends the admin back.
  await ordersLink(page).click();
  await expect(page).not.toHaveURL(/\/login$/);
  await expect(ordersLink(page)).toBeVisible();

  await ordersLink(page).click();
  await expect(page).toHaveURL(/\/admin\/orders$/);
});
