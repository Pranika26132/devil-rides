import type { NextConfig } from "next";

// Nearly every page in Devil Rides depends on who is signed in, so we keep the
// classic request-time rendering model (Cache Components off).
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
