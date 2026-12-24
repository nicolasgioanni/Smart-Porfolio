// @vitest-environment node
import { describe, expect, it } from "vitest";
import { reviewReports } from "./review.mjs";

const domain = "mail.nicolasmgioanni.dev";
const uri = "mailto:re+fixture@dmarc.postmarkapp.com";
const now = Date.parse("2026-10-12T12:00:00Z");
const content = `v=DMARC1; p=none; rua=${uri}`;
const record = { policy: "none", modifiedAt: Date.parse("2026-09-01T00:00:00Z"), content, reportingUri: uri };
const queries = {
  [`_dmarc.${domain}`]: content,
  [`${domain}._report._dmarc.dmarc.postmarkapp.com`]: "v=DMARC1;",
  "dmarc.postmarkapp.com": "10 inbound.postmarkapp.com.",
  [`send.${domain}:16`]: "v=spf1 include:amazonses.com ~all",
  [`resend._domainkey.${domain}`]: "v=DKIM1; p=YWJj",
  [`send.${domain}:15`]: "10 feedback-smtp.us-east-1.amazonses.com."
};
const row = {
  count: 1,
  header_from: domain,
  policy_evaluated_dkim: "pass",
  policy_evaluated_spf: "pass",
  policy_evaluated_disposition: "none",
  dkim_result: "pass",
  dkim_domain: domain,
  spf_result: "pass",
  spf_domain: `send.${domain}`
};
const entry = (id, begin, end) => ({
  id,
  domain,
  external_id: `report-${id}`,
  organization_name: "reporter",
  date_range_begin: begin,
  date_range_end: end
});
const weeks = [
  entry(1, "2026-09-28T00:00:00Z", "2026-10-04T23:59:59Z"),
  entry(2, "2026-10-05T00:00:00Z", "2026-10-11T23:59:59Z")
];
const json = (body, status = 200, type = "application/json") =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": type } });
function fixture({ alterDns, entries = weeks, rows = [row], postmarkStatus = 200 } = {}) {
  const calls = [];
  const fetcher = async (address, options) => {
    const url = new URL(address);
    calls.push({ url, options });
    expect(options.redirect).toBe("manual");
    if (url.hostname !== "dmarc.postmarkapp.com") {
      expect(options.headers["X-Api-Token"]).toBeUndefined();
      const name = url.searchParams.get("name"),
        type = Number(url.searchParams.get("type"));
      let value = queries[`${name}:${type}`] ?? queries[name];
      if (alterDns) value = alterDns({ url, name, type, value });
      return json({ Status: 0, Answer: [{ name, type, data: value }] }, 200, "application/dns-json");
    }
    expect(options.headers["X-Api-Token"]).toBe("private-token");
    if (postmarkStatus !== 200) return json({}, postmarkStatus);
    if (url.pathname === "/records/my") return json({ domain, reporting_uri: uri });
    if (url.pathname === "/records/my/reports") return json({ meta: { total: entries.length, next: null }, entries });
    const item = entries.find((item) => url.pathname === `/records/my/reports/${item.id}`);
    return json({ ...item, records: rows });
  };
  return { fetcher, calls };
}
const run = (fetcher, change = {}) => reviewReports({ record, now, token: "private-token", fetcher, ...change });

describe("independent worker review", () => {
  it("requires matching public DNS and returns the bounded two-week aggregate", async () => {
    const f = fixture();
    expect(await run(f.fetcher)).toEqual({ status: "review", cleanWeeks: 2 });
    expect(f.calls).toHaveLength(16);
    expect(f.calls.filter(({ url }) => url.hostname !== "dmarc.postmarkapp.com")).toHaveLength(12);
    // Free aggregate reports omit selectors and shared sender IPs may change;
    // private selector and sender evidence is a separate controller gate.
    const changingIps = fixture({
      rows: [
        { ...row, source_ip: "192.0.2.1" },
        { ...row, source_ip: "192.0.2.2" }
      ]
    });
    expect(await run(changingIps.fetcher)).toEqual({ status: "review", cleanWeeks: 2 });
  });
  it("holds on disagreements, DNS failures, API mismatches and invalid record data", async () => {
    const mismatch = fixture({
      alterDns: ({ url, name, value }) =>
        url.hostname === "dns.google" && name.startsWith("_dmarc.") ? content.replace("p=none", "p=reject") : value
    });
    expect(await run(mismatch.fetcher)).toEqual({ status: "unavailable", cleanWeeks: 0 });
    const failed = fixture({ alterDns: ({ name, value }) => (name.startsWith("resend.") ? "invalid" : value) });
    expect(await run(failed.fetcher)).toEqual({ status: "investigate", cleanWeeks: 0 });
    const apiMismatch = fixture();
    expect(await run(apiMismatch.fetcher, { record: { ...record, policy: "reject" } })).toEqual({
      status: "investigate",
      cleanWeeks: 0
    });
    expect(apiMismatch.calls).toHaveLength(0);
    const dnsMismatch = fixture({
      alterDns: ({ name, value }) => (name.startsWith("_dmarc.") ? content.replace("p=none", "p=reject") : value)
    });
    expect(await run(dnsMismatch.fetcher)).toEqual({ status: "investigate", cleanWeeks: 0 });
    expect(dnsMismatch.calls).toHaveLength(12);
    expect(await run(apiMismatch.fetcher, { record: { ...record, modifiedAt: now + 1 } })).toEqual({
      status: "unavailable",
      cleanWeeks: 0
    });
  });
  it("does not promote coverage preceding the latest DNS record change", async () => {
    const f = fixture();
    expect(await run(f.fetcher, { record: { ...record, modifiedAt: Date.parse("2026-10-01T00:00:00Z") } })).toEqual({
      status: "insufficient",
      cleanWeeks: 0
    });
    const suspect = fixture({ rows: [{ ...row, dkim_result: "fail" }] });
    expect(await run(suspect.fetcher, { record: { ...record, modifiedAt: now } })).toEqual({
      status: "investigate",
      cleanWeeks: 0
    });
  });
  it("investigates sender and selector changes and holds on missing raw evidence", async () => {
    for (const bad of [
      { dkim_result: "fail" },
      { spf_result: "fail" },
      { dkim_domain: "other.example" },
      { spf_domain: "other.example" },
      { header_from: "other.example" },
      { dkim_selector: "other" }
    ]) {
      expect(await run(fixture({ rows: [{ ...row, ...bad }] }).fetcher)).toEqual({
        status: "investigate",
        cleanWeeks: 0
      });
    }
    expect(await run(fixture({ rows: [{ ...row, dkim_result: null }] }).fetcher)).toEqual({
      status: "insufficient",
      cleanWeeks: 0
    });
  });
  it("rejects redirects, never follows untrusted endpoints, and does not leak failures", async () => {
    for (const code of [301, 302, 303, 307, 308]) {
      expect(await run(fixture({ postmarkStatus: code }).fetcher)).toEqual({ status: "unavailable", cleanWeeks: 0 });
    }
    const f = fixture();
    expect(
      await run(async (...args) =>
        args[0].includes("postmarkapp.com/records") ? Promise.reject(Error("private-token")) : f.fetcher(...args)
      )
    ).toEqual({ status: "unavailable", cleanWeeks: 0 });
  });
  it("caps all Postmark list and detail traffic without a partial pass", async () => {
    const entries = Array.from({ length: 19 }, (_, i) => ({
      ...weeks[i % 2],
      id: i + 1,
      external_id: `unique-${i}`,
      organization_name: `reporter-${i}`
    }));
    const f = fixture({ entries });
    expect(await run(f.fetcher)).toEqual({ status: "unavailable", cleanWeeks: 0 });
    expect(f.calls).toHaveLength(30);
  });
});
