// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { observeSite } from "./site.mjs";
import { runObservability } from "./run.mjs";

const dnsNames = ["dmarc", "dmarc-authorization", "dmarc-report-mx", "mail-spf", "mail-dkim", "mail-return-mx"];
const dnsResult = () => ({
  findings: dnsNames.map((check) => ({ check, status: "pass" })),
  policy: "none",
  reportingUri: "mailto:re+private@dmarc.postmarkapp.com"
});
const siteChecks = (
  await observeSite({
    fetcher: async () => {
      throw Error();
    }
  })
).map(({ check }) => ({ check, status: "pass", ...(check === "route-home-status" ? { durationMs: 10 } : {}) }));

describe("observability CLI report", () => {
  it("reports all passing public checks as fixed counts", async () => {
    const result = await runObservability("public", { dns: async () => dnsResult(), site: async () => siteChecks });
    expect(result.soc).toBe("81 0 0");
    expect(result.markdown).not.toContain(dnsResult().reportingUri);
    expect(result.exitCode).toBe(0);
  });
  it("still checks the site when DNS is unavailable", async () => {
    const result = await runObservability("public", {
      dns: async () => {
        throw Error("SECRET");
      },
      site: async () => siteChecks
    });
    expect(result.exitCode).toBe(1);
    expect(result.soc).toBe("75 0 6");
    expect(result.markdown).toContain("| Passed | 75 |");
    expect(result.markdown).toContain("| home | 10 ms |");
    expect(result.markdown).not.toContain("SECRET");
  });
  it("fails closed on malformed results and never reflects untrusted data", async () => {
    const result = await runObservability("public", {
      dns: async () => ({ findings: [{ check: "PRIVATE URI", status: "pass" }] }),
      site: async () => [{ check: "SECRET", status: "pass" }]
    });
    expect(result.exitCode).toBe(1);
    expect(result.soc).toBe("0 0 81");
    expect(result.markdown).toContain("| Unavailable | 81 |");
    expect(result.markdown).not.toMatch(/SECRET|PRIVATE|URI/);
  });
  it("reports failed checks by fixed names", async () => {
    const findings = dnsResult();
    findings.findings[0].status = "fail";
    const result = await runObservability("public", { dns: async () => findings, site: async () => siteChecks });
    expect(result.exitCode).toBe(1);
    expect(result.soc).toBe("80 1 0");
    expect(result.markdown).toContain("| dmarc | fail |");
  });
  it("rejects the retired Postmark command before making any requests", async () => {
    const observe = vi.fn();
    const result = await runObservability("postmark", { dns: observe, site: observe });
    expect(result.exitCode).toBe(1);
    expect(result.soc).toBeUndefined();
    expect(result.markdown).toContain("Invalid observation mode");
    expect(observe).not.toHaveBeenCalled();
  });
});
