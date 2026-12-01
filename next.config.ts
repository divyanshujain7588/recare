import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every screen is per-user and session-gated, so pages render dynamically per request.
  // Cache Components (static shell prerendering) brings no benefit here and is left off.
  cacheComponents: false,
  poweredByHeader: false,
  experimental: {
    // Smart voice sends a short recording (base64) to a server action.
    serverActions: {
      bodySizeLimit: "3mb",
      // Firebase Hosting (recare-clinic.web.app) forwards requests to Cloud Run.
      allowedOrigins: ["recare-clinic.web.app", "recare-clinic.firebaseapp.com"],
    },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Microphone only for our own pages (voice registration); camera and location stay off.
          { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
