/**
 * Plain HTML 404 page for Route Handlers that answer storefront URLs
 * (e.g. the short category redirects). notFound() in a Route Handler sends
 * an empty body, which shows a blank page to a visitor who mistyped a URL.
 * Static markup only: nothing from the request is echoed back.
 */
const NOT_FOUND_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Page Not Found | ANGKON</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#530911;color:#fff;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;text-align:center;padding:24px}
  p.code{margin:0;letter-spacing:.2em;font-size:13px;color:#E1B76F}
  h1{margin:8px 0 12px;font-size:36px;text-transform:uppercase}
  p.text{margin:0 0 24px;font-size:15px;color:rgba(255,255,255,.85)}
  a{display:inline-block;margin:4px;padding:12px 20px;border:1px solid #E1B76F;border-radius:12px;color:#fff;text-decoration:none;font-weight:700;font-size:14px}
  a:hover{background:#680c16}
</style>
</head>
<body>
<main>
  <p class="code">404</p>
  <h1>Page Not Found</h1>
  <p class="text">The page you are looking for does not exist or has been moved.</p>
  <a href="/">Go Home</a>
  <a href="/products">Shop All</a>
</main>
</body>
</html>`;

export function storefrontNotFoundResponse(): Response {
  return new Response(NOT_FOUND_HTML, {
    status: 404,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}
