import type { NextConfig } from "next";

// Static export: `npm run build` writes plain HTML/JS/JSON files to out/. No server is needed;
// host the folder on any static host (nginx, S3, CloudFront, Amplify, Netlify, GitHub Pages).
// Set NEXT_PUBLIC_BASE_PATH (e.g. "/4d-demo") only when the site is served from a sub-path.
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  basePath: basePath || undefined,
  images: { unoptimized: true },
  reactStrictMode: true,
  poweredByHeader: false,
};

export default nextConfig;
