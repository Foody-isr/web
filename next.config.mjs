import { withSentryConfig } from "@sentry/nextjs/config";

/** @type {import('next').NextConfig} */
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), usb=()" },
  {
    key: "Content-Security-Policy",
    value: "base-uri 'self'; object-src 'none'; frame-ancestors https://admin.foody-pos.co.il https://dev-admin.foody-pos.co.il http://localhost:3003",
  },
];

const verifoneCheckoutOrigins = [
  "https://cst.test-gsc.vfims.com",
  "https://cst.checkout.vficloud.net",
  "https://emea.gsc.verifone.cloud",
];

const releaseSha = process.env.VERCEL_GIT_COMMIT_SHA || "";
const uploadSourcemaps = Boolean(releaseSha && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT && process.env.SENTRY_AUTH_TOKEN);

const nextConfig = {
  // NOTE: do NOT add a `redirects()` entry for `source: "/"` here.
  // next.config redirects run BEFORE middleware, so they fire on every host
  // this deployment serves — including restaurant custom domains such as
  // mamietlv.co.il — before middleware can rewrite `/` to `/r/{slug}`.
  // The marketing-site redirect for the Foody app root lives in middleware.ts,
  // where the host is known.
  poweredByHeader: false,
  env: { NEXT_PUBLIC_FOODY_RELEASE: releaseSha },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      ...["/api/loyalty-wallet/:path*", "/api/customer-api/loyalty/wallet/:path*"].map(source => ({ source, headers: [
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Cache-Control", value: "no-store" },
      ] })),
      ...["/order/cart", "/order/checkout", "/order/confirmation/:orderId", "/order/payment/:orderId", "/r/:restaurantId/payment/checkout/:orderId"].map(source => ({ source, headers: [
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
        { key: "Cache-Control", value: "private, no-store" },
      ] })),
      { source: "/order/payment/:orderId", headers: [
        { key: "Content-Security-Policy", value: [
          "base-uri 'self'",
          "object-src 'none'",
          "frame-ancestors 'none'",
          `frame-src ${verifoneCheckoutOrigins.join(" ")}`,
          `script-src 'self' 'unsafe-inline' ${process.env.NODE_ENV === "development" ? "'unsafe-eval' " : ""}${verifoneCheckoutOrigins.map(origin => origin + "/v2/loader.js").join(" ")}`,
        ].join("; ") },
      ] },
    ];
  },
  images: {
    // Restaurant-controlled image URLs must be fetched by the browser, not by
    // the Next.js server, so a crafted URL cannot turn image optimisation into
    // an SSRF primitive against internal infrastructure.
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**"
      }
    ]
  }
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  telemetry: false,
  sourcemaps: { disable: !uploadSourcemaps, deleteSourcemapsAfterUpload: true },
  release: { name: releaseSha ? `foodyweb@${releaseSha}` : undefined, create: uploadSourcemaps, finalize: uploadSourcemaps },
});
