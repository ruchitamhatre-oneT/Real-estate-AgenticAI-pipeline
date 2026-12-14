import type { NextConfig } from "next";

// The browser always calls the API on the same origin (/api/v1/...), so httpOnly cookies work and no
// CORS is needed. Locally Next.js forwards /api/v1/* to FastAPI. On AWS the load balancer routes
// /api/* to FastAPI directly and this rewrite is not used.
const backend = process.env.BACKEND_INTERNAL_URL || "http://localhost:8000";

const nextConfig: NextConfig = {
  output: "standalone",
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: {
    proxyTimeout: 10 * 60 * 1000, // large IFC uploads go through the local rewrite
  },
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: `${backend}/api/v1/:path*` }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      },
    ];
  },
};

export default nextConfig;
