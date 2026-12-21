import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const rule = readJson("../../security/contact-rate-limit.json");
const routes = readJson("../../public/_routes.json");

const verify = "/api/contact/verify";
const contact = "/api/contact";

describe("Cloudflare Free contact rate-limit operator profile", () => {
  it("covers exactly the Function routes using only the reviewed Free rule fields", () => {
    expect(routes.exclude).toEqual([]);
    expect(rule).toEqual({
      ref: "contact_api_free_rate_limit",
      description: "Limit requests to both contact endpoints",
      expression: `http.request.uri.path in {${routes.include.map((path) => `"${path}"`).join(" ")}}`,
      action: "block",
      ratelimit: {
        characteristics: ["cf.colo.id", "ip.src"],
        period: 10,
        requests_per_period: 30,
        mitigation_timeout: 10,
      },
    });
    expect(new Set(routes.include)).toEqual(new Set([verify, contact]));
  });

  it("leaves shared-IP headroom for concurrent normal, correction, and resend flows", () => {
    // Compress all requests into one window as an upper bound, although resend cooldown takes longer
    const normal = [verify, verify, verify, contact]; // gate, send, verify, delivery
    const correction = [verify, verify, verify, verify, verify, contact]; // two wrong codes before success
    const resend = [verify, verify, verify, verify, contact]; // includes resuming an earlier send
    const concurrent = [...normal, ...normal, ...normal, ...correction, ...resend];
    expect(concurrent.every((path) => routes.include.includes(path))).toBe(true);
    expect(concurrent.length).toBeLessThan(rule.ratelimit.requests_per_period);
    expect(rule.ratelimit.period).toBe(10);
  });
});
