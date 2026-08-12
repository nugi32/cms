import type { NextConfig } from "next";

const securityHeaders = [
  // Defense in depth against any route ever serving something a browser
  // would try to execute. Uploaded media itself is now served straight
  // from Cloudinary's CDN (see lib/cloudinary.ts), not from this app.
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
  experimental: {
    serverActions: {
      // Server Actions default to a 1MB request body limit, which is well
      // under lib/cloudinary.ts's own MAX_UPLOAD_BYTES (8MB) image cap.
      // Without raising this, any upload over 1MB is rejected by Next.js
      // itself before uploadBlobAction ever runs. Keep this in sync with
      // MAX_UPLOAD_BYTES in lib/cloudinary.ts.
      bodySizeLimit: "10mb",
    },
  },
};

export default nextConfig;
