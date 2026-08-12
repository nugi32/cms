import type { NextConfig } from "next";

const securityHeaders = [
  // Defense in depth against the upload route ever serving something a
  // browser would try to execute — see app/api/media/[pathname]/route.ts,
  // which also sets this directly, but it's cheap to enforce site-wide too.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // No embedding this app in a frame/iframe on another origin (clickjacking).
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Disable powerful browser features this app never needs.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
  },
];

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
