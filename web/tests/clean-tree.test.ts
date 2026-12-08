// @vitest-environment node
//
// Task 102, UX must-fix: running the viewer must leave the working tree clean.
// `next dev` writes web/AGENTS.md unless both switches below are off.
import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";

describe("next dev and next build write no files into the repository", () => {
  it("turns off the generated AGENTS.md", () => {
    expect(nextConfig.agentRules).toBe(false);
  });

  it("turns off the upgrade instructions appended to AGENTS.md", () => {
    expect(nextConfig.experimental?.agentUpgrade).toBe(false);
  });
});
