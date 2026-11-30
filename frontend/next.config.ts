import type { NextConfig } from "next";
import path from "node:path";

const api = process.env.API_URL || "http://127.0.0.1:5000";
const config: NextConfig = {
  devIndicators: false,
  turbopack: { root: path.resolve(__dirname, "../..") },
  async rewrites() {
    return [{ source: "/api/:path*", destination: api + "/api/:path*" }];
  },
};

export default config;
