import { beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => vi.resetModules());

describe("chunk recovery", () => {
  const error = new Error("Failed to load chunk /_next/static/chunks/example.js");

  it("allows one recovery for an affected client navigation", async () => {
    const { claimChunkRecovery } = await import("@/components/layout/chunkRecovery");
    expect(claimChunkRecovery(error, "/projects", "https://example.com/")).toBe(true);
    expect(claimChunkRecovery(error, "/projects", "https://example.com/")).toBe(false);
  });

  it("does not recover a direct document load or unrelated error", async () => {
    const { claimChunkRecovery } = await import("@/components/layout/chunkRecovery");
    expect(claimChunkRecovery(error, "/projects", "https://example.com/projects/")).toBe(false);
    expect(claimChunkRecovery(new Error("render failure"), "/projects", "https://example.com/")).toBe(false);
    expect(claimChunkRecovery(error, "/contact", "https://example.com/")).toBe(false);
  });
});
