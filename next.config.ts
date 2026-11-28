import type { NextConfig } from "next";

// Cache Components are off on purpose: almost every page here is client-side
// and per-user, and the live link must be boring and reliable (see DECISIONS.md).
const nextConfig: NextConfig = {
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
