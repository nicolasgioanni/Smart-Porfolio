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
    expect(result.exitCode).toBe(0);
  });
  it("keeps public checks independent and never reads the token", async () => {
    const env = {
      get POSTMARK_DMARC_TOKEN() {
        throw Error("SECRET");
      }
    };
    const result = await runObservability("public", {
      dns: async () => {
        throw Error("SECRET");
      },
      site: async () => siteChecks,
      env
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
  it("requires all DNS findings before accessing a token or contacting Postmark", async () => {
    const postmark = vi.fn();
    const dns = dnsResult();
    dns.findings[2].status = "unavailable";
    const result = await runObservability("postmark", {
      dns: async () => dns,
      postmark,
      env: {
        get POSTMARK_DMARC_TOKEN() {
          throw Error("SECRET");
        }
      }
    });
    expect(result.exitCode).toBe(1);
    expect(result.soc).toBe("unavailable unavailable 0");
    expect(result.markdown).toContain("Check public DNS");
    expect(postmark).not.toHaveBeenCalled();
    expect(result.markdown).not.toMatch(/SECRET|private/);
  });
  it.each([
    ["insufficient", 1, 0, "HOLD"],
    ["review", 2, 0, "REVIEW"],
    ["unconfigured", 0, 1, "UNCONFIGURED"],
    ["unavailable", 0, 1, "UNAVAILABLE"],
    ["investigate", 0, 1, "INVESTIGATE"]
  ])("handles %s without exposing credentials or report details", async (status, cleanWeeks, exitCode, label) => {
    const postmark = vi.fn(async () => ({ status, cleanWeeks, extra: "SECRET PRIVATE URI" }));
    const result = await runObservability("postmark", {
      dns: async () => dnsResult(),
      postmark,
      env: { POSTMARK_DMARC_TOKEN: "SECRET" }
    });
    expect(postmark).toHaveBeenCalledWith({
      token: "SECRET",
      policy: "none",
      reportingUri: dnsResult().reportingUri,
      now: expect.any(Date)
    });
    expect(result.exitCode).toBe(exitCode);
    expect(result.soc).toBe(`none ${status} ${cleanWeeks}`);
    expect(result.markdown).toContain(label);
    expect(result.markdown).toContain("| Verified current policy | none |");
    expect(result.markdown).not.toMatch(/SECRET|PRIVATE|private|mailto/);
    if (status === "unconfigured") expect(result.markdown).toContain("POSTMARK_DMARC_TOKEN");
    if (status === "review")
      expect(result.markdown).toMatch(
        /each stage’s reporting window.*legitimate traffic independently.*current policy.*prior approvals/
      );
  });
  it("shows the same two completed UTC reporting windows sent to Postmark", async () => {
    const now = new Date("2026-10-05T13:17:00Z");
    const postmark = vi.fn(async () => ({ status: "insufficient", cleanWeeks: 0 }));
    const result = await runObservability("postmark", { dns: async () => dnsResult(), postmark, env: {}, now });
    expect(postmark.mock.calls[0][0].now).toBe(now);
    expect(result.markdown).toContain("| Week 1 (UTC) | 2026-09-21 to 2026-09-28 (end exclusive) |");
    expect(result.markdown).toContain("| Week 2 (UTC) | 2026-09-28 to 2026-10-05 (end exclusive) |");
  });
  it.each(["none", "quarantine", "reject"])("reports only the validated %s policy", async (policy) => {
    const dns = { ...dnsResult(), policy };
    const result = await runObservability("postmark", {
      dns: async () => dns,
      postmark: async () => ({ status: "review", cleanWeeks: 2 }),
      env: {}
    });
    expect(result.soc).toBe(`${policy} review 2`);
  });
  it("rejects forged or throwing review outcomes without reflecting provider text", async () => {
    for (const postmark of [
      async () => ({ status: "review", cleanWeeks: 0 }),
      async () => {
        throw Error("SECRET");
      }
    ]) {
      const result = await runObservability("postmark", { dns: async () => dnsResult(), postmark, env: {} });
      expect(result.exitCode).toBe(1);
      expect(result.soc).toBe("none unavailable 0");
      expect(result.markdown).toContain("UNAVAILABLE");
      expect(result.markdown).not.toContain("SECRET");
    }
  });
});
