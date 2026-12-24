import { describe, expect, it, vi } from "vitest";
import { siteRoutePaths } from "../../src/lib/routing/siteRoutes";
import { observeSite } from "./site.mjs";

const common = {
  "strict-transport-security": "max-age=31536000",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "permissions-policy": "camera=(), geolocation=(), microphone=(), payment=(), usb=()"
};
const staticHeaders = {
  ...common,
  "content-type": "text/html; charset=utf-8",
  "referrer-policy": "strict-origin-when-cross-origin",
  "content-security-policy":
    "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'"
};
const functionHeaders = {
  ...common,
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
  allow: "POST",
  "content-security-policy": "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
};
const identity = {
  schemaVersion: 2,
  commitSha: "a".repeat(40),
  contentHash: "b".repeat(64),
  generatedAt: "2026-01-01T00:00:00Z",
  deployedAt: "2026-01-01T00:00:00Z",
  target: "production",
  publicBuildInputDigest: "c".repeat(64),
  producer: { kind: "github-actions", runId: "1", runNumber: 1, attempt: 1 }
};
function fixture(address) {
  const u = new URL(address);
  if (u.hostname.startsWith("www."))
    return new Response(null, {
      status: 301,
      headers: { location: "https://nicolasmgioanni.dev/", "strict-transport-security": "max-age=31536000" }
    });
  if (u.pathname === "/content-version.json")
    return Response.json(
      { ...identity, target: u.hostname.startsWith("develop.") ? "preview" : "production" },
      { headers: { "cache-control": "no-store", pragma: "no-cache" } }
    );
  if (u.pathname.startsWith("/api/")) return new Response(null, { status: 405, headers: functionHeaders });
  return new Response(null, { headers: staticHeaders });
}
const find = (report, check) => report.find((item) => item.check === check);

describe("public site observation", () => {
  it("checks every registered route and public posture without credentials or response data", async () => {
    const fetcher = vi.fn(async (url) => fixture(url));
    const report = await observeSite({ fetcher });
    expect(report.filter((item) => item.status !== "pass")).toEqual([]);
    const routeCalls = fetcher.mock.calls.filter(
      ([url, options]) =>
        new URL(url).origin === "https://nicolasmgioanni.dev" &&
        options.method === "HEAD" &&
        !new URL(url).pathname.startsWith("/api/")
    );
    expect(new Set(routeCalls.map(([url]) => new URL(url).pathname))).toEqual(new Set(siteRoutePaths));
    expect(report.filter(({ check }) => /^route-.*-status$/.test(check))).toHaveLength(siteRoutePaths.length);
    for (const [url, options] of fetcher.mock.calls) {
      expect(new URL(url).hostname).not.toBe("api.github.com");
      expect(["GET", "HEAD"]).toContain(options.method);
      expect(options.redirect).toBe("manual");
      expect(options.headers.Authorization).toBeUndefined();
    }
    expect(report.every((item) => Object.keys(item).every((key) => ["check", "status", "durationMs"].includes(key)))).toBe(true);
    expect(JSON.stringify(report)).not.toMatch(/nicolasmgioanni|content-security-policy|sha256|commitSha/);
  });
  it("fails redirects and malformed headers without exposing remote values", async () => {
    const fetcher = async (url) =>
      new URL(url).pathname === "/experience"
        ? new Response(null, { status: 302, headers: { location: "https://private.example/SECRET", "content-type": "PRIVATE" } })
        : fixture(url);
    const report = await observeSite({ fetcher });
    expect(find(report, "route-experience-status").status).toBe("fail");
    expect(find(report, "route-experience-content-type").status).toBe("fail");
    expect(find(report, "route-experience-headers").status).toBe("fail");
    expect(JSON.stringify(report)).not.toMatch(/SECRET|private\.example|PRIVATE/);
  });
  it("marks thrown errors and malformed identity unavailable without leaking details", async () => {
    const report = await observeSite({
      fetcher: async (url) => {
        if (new URL(url).pathname === "/content-version.json")
          return new Response("PRIVATE BODY", { headers: { "content-type": "application/json" } });
        if (new URL(url).pathname === "/projects") throw new Error("SECRET NETWORK ERROR");
        return fixture(url);
      }
    });
    expect(find(report, "apex-identity").status).toBe("unavailable");
    expect(find(report, "apex-schema-v2").status).toBe("unavailable");
    expect(find(report, "route-projects-status").status).toBe("unavailable");
    expect(JSON.stringify(report)).not.toMatch(/PRIVATE|SECRET/);
  });
  it.each([
    { commitSha: "d".repeat(40) },
    { contentHash: "e".repeat(64) },
    { publicBuildInputDigest: "f".repeat(64) },
    { producer: { ...identity.producer, runId: "2" } }
  ])("detects production identity drift without emitting metadata", async (change) => {
    const report = await observeSite({
      fetcher: async (url) => {
        const u = new URL(url);
        if (u.hostname === "smart-portfolio-bds.pages.dev" && u.pathname === "/content-version.json") {
          return Response.json({ ...identity, ...change });
        }
        return fixture(url);
      }
    });
    expect(find(report, "production-identity-consistency").status).toBe("fail");
    expect(JSON.stringify(report)).not.toMatch(/commitSha|contentHash|runId|dddddddd/);
  });
  it("marks missing and malformed production identity unavailable", async () => {
    for (const response of [
      new Response("PRIVATE", { headers: { "content-type": "application/json" } }),
      Response.json({ ...identity, producer: {} })
    ]) {
      const report = await observeSite({
        fetcher: async (url) => {
          const u = new URL(url);
          return u.hostname === "smart-portfolio-bds.pages.dev" && u.pathname === "/content-version.json"
            ? response
            : fixture(url);
        }
      });
      expect(find(report, "production-identity-consistency").status).toBe("unavailable");
      expect(JSON.stringify(report)).not.toContain("PRIVATE");
    }
  });
  it("does not compare preview identity against production", async () => {
    const report = await observeSite({
      fetcher: async (url) => {
        const u = new URL(url);
        return u.hostname.startsWith("develop.") && u.pathname === "/content-version.json"
          ? Response.json({ ...identity, target: "preview", commitSha: "d".repeat(40) })
          : fixture(url);
      }
    });
    expect(find(report, "production-identity-consistency").status).toBe("pass");
  });
  it("times out a fetcher that ignores abort", async () => {
    vi.useFakeTimers();
    try {
      const result = observeSite({
        fetcher: async (url) => (new URL(url).pathname === "/experience" ? new Promise(() => {}) : fixture(url))
      });
      await vi.advanceTimersByTimeAsync(8001);
      expect(find(await result, "route-experience-status").status).toBe("unavailable");
    } finally {
      vi.useRealTimers();
    }
  });
});
