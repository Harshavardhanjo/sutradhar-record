import type { NextConfig } from "next";

// Cache Components are off on purpose: almost every page here is client-side
// and per-user, and the live link must be boring and reliable (see DECISIONS.md).
const nextConfig: NextConfig = {
  // Dev only: lets a Cloudflare quick tunnel (cloudflared tunnel --url) load the dev server's scripts,
  // so a friend can click through the local build. No effect on production.
  allowedDevOrigins: ["*.trycloudflare.com"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
