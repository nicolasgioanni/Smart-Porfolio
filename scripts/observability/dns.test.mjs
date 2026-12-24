import { describe, expect, it, vi } from "vitest";
import { observeDns } from "./dns.mjs";

const values = {
  "_dmarc.mail.nicolasmgioanni.dev": "v=DMARC1; p=none; adkim=r; aspf=r; rua=mailto:re+fixture@dmarc.postmarkapp.com",
  "mail.nicolasmgioanni.dev._report._dmarc.dmarc.postmarkapp.com": "v=DMARC1;",
  "dmarc.postmarkapp.com": "10 inbound.postmarkapp.com.",
  "send.mail.nicolasmgioanni.dev/16": "v=spf1 include:amazonses.com ~all",
  "send.mail.nicolasmgioanni.dev/15": "10 feedback-smtp.us-east-1.amazonses.com.",
  "resend._domainkey.mail.nicolasmgioanni.dev": "v=DKIM1; p=ZmFrZQ=="
};
function fixture(change = () => {}) {
  return vi.fn(async (url, options) => {
    const u = new URL(url),
      name = u.searchParams.get("name"),
      type = Number(u.searchParams.get("type"));
    const data = values[`${name}/${type}`] ?? values[name];
    const record = { name: `${name}.`, type, data: type === 16 && u.hostname === "cloudflare-dns.com" ? `"${data}"` : data };
    const result = { Status: 0, Answer: [record] };
    change(result, u);
    expect(options.redirect).toBe("manual");
    expect(options.headers.Authorization).toBeUndefined();
    return Response.json(result);
  });
}
const status = (report, check) => report.findings.find((f) => f.check === check).status;
describe("DNS observation", () => {
  it("requires matching independent observations and returns only approved DMARC metadata", async () => {
    const fetcher = fixture();
    const report = await observeDns({ fetcher });
    expect(report.findings.every((f) => f.status === "pass")).toBe(true);
    expect(report.policy).toBe("none");
    expect(report.reportingUri).toBe("mailto:re+fixture@dmarc.postmarkapp.com");
    expect(fetcher).toHaveBeenCalledTimes(12);
    expect(JSON.stringify(report.findings)).not.toMatch(/fixture|ZmFrZQ|nicolasmgioanni/);
  });
  it("rejects duplicate or unsafe DMARC without exposing its URI", async () => {
    for (const mutate of [
      (r) => {
        r.Answer.push({ ...r.Answer[0] });
      },
      (r) => {
        r.Answer[0].data = "v=DMARC1; p=reject; rua=mailto:PRIVATE@evil.example";
      }
    ]) {
      const report = await observeDns({
        fetcher: fixture((r, u) => {
          if (u.searchParams.get("name").startsWith("_dmarc.")) mutate(r);
        })
      });
      expect(status(report, "dmarc")).toBe("fail");
      expect(report.policy).toBeUndefined();
      expect(report.reportingUri).toBeUndefined();
      expect(JSON.stringify(report)).not.toMatch(/PRIVATE|evil/);
    }
  });
  it("admits only the approved DMARC tags and subdomain policy", async () => {
    const baseline = "v=DMARC1; p=none; adkim=r; aspf=r; rua=mailto:re+fixture@dmarc.postmarkapp.com";
    for (const extra of ["ruf=mailto:private@example.invalid", "pct=100", "t=y", "sp=reject", "fo=1", "unknown=value"]) {
      const report = await observeDns({
        fetcher: fixture((r, u) => {
          if (u.searchParams.get("name").startsWith("_dmarc.")) r.Answer[0].data = `${baseline}; ${extra}`;
        })
      });
      expect(status(report, "dmarc")).toBe("fail");
      expect(report.reportingUri).toBeUndefined();
    }
    for (const policy of ["none", "quarantine", "reject"]) {
      const report = await observeDns({
        fetcher: fixture((r, u) => {
          if (u.searchParams.get("name").startsWith("_dmarc."))
            r.Answer[0].data = `${baseline.replace("p=none", `p=${policy}`)}; sp=none`;
        })
      });
      expect(status(report, "dmarc")).toBe("pass");
      expect(report.policy).toBe(policy);
    }
  });
  it("rejects strict alignment and duplicate DKIM records", async () => {
    const report = await observeDns({
      fetcher: fixture((r, u) => {
        const name = u.searchParams.get("name");
        if (name.startsWith("_dmarc.")) r.Answer[0].data = r.Answer[0].data.replace("adkim=r", "adkim=s");
        if (name.startsWith("resend.")) r.Answer.push({ ...r.Answer[0] });
      })
    });
    expect(status(report, "dmarc")).toBe("fail");
    expect(status(report, "mail-dkim")).toBe("fail");
    expect(report.reportingUri).toBeUndefined();
  });
  it("treats disagreement, truncation, errors and redirects as unavailable without leaking errors", async () => {
    const fetcher = fixture((r, u) => {
      if (u.hostname === "dns.google" && u.searchParams.get("name").startsWith("_dmarc.")) r.Answer[0].data = "PRIVATE";
      if (u.searchParams.get("name").startsWith("resend.")) r.TC = true;
    });
    const report = await observeDns({
      fetcher: async (url, options) => {
        if (url.includes("dmarc.postmarkapp.com&type=15")) throw Error("SECRET");
        if (url.includes("send.mail") && url.includes("type=15"))
          return new Response(null, { status: 302, headers: { location: "https://secret.example/" } });
        return fetcher(url, options);
      }
    });
    expect(status(report, "dmarc")).toBe("unavailable");
    expect(status(report, "mail-dkim")).toBe("unavailable");
    expect(status(report, "dmarc-report-mx")).toBe("unavailable");
    expect(status(report, "mail-return-mx")).toBe("unavailable");
    expect(JSON.stringify(report)).not.toMatch(/PRIVATE|SECRET|secret/);
  });
  it("rejects oversized responses and duplicate DKIM tags", async () => {
    const report = await observeDns({
      fetcher: async (url, options) => {
        if (url.includes("dmarc.postmarkapp.com&type=15"))
          return new Response("private", { headers: { "content-type": "application/json", "content-length": "65537" } });
        return fixture((r, u) => {
          if (u.searchParams.get("name").startsWith("resend.")) r.Answer[0].data = "v=DKIM1; p=ZmFrZQ==; p=ZmFrZQ==";
        })(url, options);
      }
    });
    expect(status(report, "dmarc-report-mx")).toBe("unavailable");
    expect(status(report, "mail-dkim")).toBe("fail");
    expect(JSON.stringify(report)).not.toContain("private");
  });
  it("enforces the deadline even if a fetcher ignores abort", async () => {
    vi.useFakeTimers();
    try {
      const pending = observeDns({ fetcher: () => new Promise(() => {}) });
      await vi.advanceTimersByTimeAsync(5001);
      expect((await pending).findings.every((f) => f.status === "unavailable")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
