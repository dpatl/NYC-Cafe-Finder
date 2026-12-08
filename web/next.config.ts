import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The repository root holds the Python pipeline; keep Next.js inside web/.
  turbopack: { root: path.resolve(import.meta.dirname) },
};

export default nextConfig;
