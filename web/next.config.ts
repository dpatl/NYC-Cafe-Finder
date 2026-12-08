import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The repository root holds the Python pipeline; keep Next.js inside web/.
  turbopack: { root: path.resolve(import.meta.dirname) },
  // `next dev` would otherwise write web/AGENTS.md on every start. Running the
  // viewer must leave the working tree clean, so both writers are off.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
