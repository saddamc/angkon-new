import type { NextConfig } from "next";

// `unsafe-eval` is only needed by the dev server (HMR / source maps). Production
// pages never use it, so it is left out there to keep the CSP strict.
const scriptEval = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";

const nextConfig: NextConfig = {
  // Optional separate build folder (e.g. NEXT_DIST_DIR=.next-prod) so a
  // production build can be tested while `next dev` is running.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Do not advertise the framework in an "X-Powered-By: Next.js" response header.
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains; preload",
          },
          {
            key: "X-XSS-Protection",
            value: "1; mode=block",
          },
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              `script-src 'self'${scriptEval} 'unsafe-inline' https://connect.facebook.net https://*.facebook.com https://www.googletagmanager.com https://static.cloudflareinsights.com`,
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "img-src 'self' data: blob: https://res.cloudinary.com https://img.angkon.net https://images.nexcraftly.com https://wsrv.nl https://images.unsplash.com https://*.fbcdn.net https://*.facebook.com https://*.google-analytics.com https://*.googletagmanager.com https://*.google.com https://*.googleapis.com https://*.gstatic.com",
              "font-src 'self' data: https://fonts.gstatic.com",
              "connect-src 'self' https://res.cloudinary.com https://img.angkon.net https://images.nexcraftly.com https://cloudflareinsights.com https://*.cloudflareinsights.com https://api.resend.com https://www.facebook.com https://*.facebook.com https://connect.facebook.net https://*.fbcdn.net https://*.run.app https://*.on.aws https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://*.google.com",
              "frame-src 'self' https://www.google.com https://maps.google.com https://*.google.com https://*.facebook.com",
              "frame-ancestors 'none'",
              "form-action 'self' https://www.facebook.com https://*.facebook.com https://securepay.sslcommerz.com https://sandbox.sslcommerz.com",
              "base-uri 'self'",
            ].join("; "),
          },
        ],
      },
    ];
  },
  async redirects() {
    return [
      // Canonical Storefront & Policy redirects (Permanent 308)
      { source: "/cart-2", destination: "/cart", permanent: true },
      { source: "/checkout-2", destination: "/checkout", permanent: true },
      { source: "/my-account-2", destination: "/my-account", permanent: true },
      { source: "/policies-2", destination: "/policies", permanent: true },
      { source: "/privacy-policy-2", destination: "/privacy-policy", permanent: true },
      { source: "/privacy", destination: "/privacy-policy", permanent: true },
      { source: "/contact-us", destination: "/contact", permanent: true },
      { source: "/delivery-timing", destination: "/delivery-time", permanent: true },
      { source: "/terms-conditions", destination: "/terms-and-conditions", permanent: true },
      { source: "/returns", destination: "/return-refund-policy", permanent: true },
      { source: "/refund-and-exchange-policies", destination: "/return-refund-policy", permanent: true },
      { source: "/on-sale", destination: "/sale", permanent: true },
      { source: "/admin/courier", destination: "/admin/couriers", permanent: true },

      { source: "/men", destination: "/product-category/men", permanent: false },
      { source: "/men/:subcategory", destination: "/product-category/men/:subcategory", permanent: false },
      { source: "/category/:slug", destination: "/product-category/:slug", permanent: true },
      { source: "/admin/meta/pixel", destination: "/admin/meta/events?tab=events-manager", permanent: false },
      { source: "/admin/meta/conversions-api", destination: "/admin/meta/events?tab=conversions-api", permanent: false },
      // Short admin aliases → canonical Meta Suite routes. These paths have no
      // page of their own, so without a redirect they 404. `/admin/settings`
      // and `/admin/pixel` are deliberately excluded — real pages live there.
      { source: "/admin/ads", destination: "/admin/meta/ads", permanent: false },
      { source: "/admin/events", destination: "/admin/meta/events", permanent: false },
      { source: "/admin/catalog", destination: "/admin/meta/catalog", permanent: false },
      // The login screen moved out of /admin so that no admin path is public.
      { source: "/admin/login", destination: "/login", permanent: false },
    ];
  },
  images: {
    // Custom loader: remote WordPress images are resized + converted to WebP
    // on the fly by the free wsrv.nl CDN (see src/lib/image-loader.ts).
    // This avoids Next.js downloading the full ~1MB original server-side to
    // resize it, which was slow and returned 500s. A 48px thumbnail now comes
    // back as a ~500-byte WebP instead of a 1MB PNG.
    loader: "custom",
    loaderFile: "./src/lib/image-loader.ts",
    // Qualities the app is allowed to request via <Image quality={...}> (homepage hero uses 95).
    qualities: [75, 95],
    minimumCacheTTL: 3600,
    dangerouslyAllowSVG: false,
  },
  experimental: {
    cpus: 1,
    agentUpgrade: "security",
  },
};

export default nextConfig;
