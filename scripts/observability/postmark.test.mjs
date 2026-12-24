// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { reviewPostmark } from "./postmark.mjs";

const domain = "mail.nicolasmgioanni.dev";
const uri = "mailto:re+public@dmarc.postmarkapp.com";
const now = new Date("2026-10-12T12:00:00Z"); // Monday
const options = { token: "private-token", policy: "none", reportingUri: uri, now };
const clean = {
  header_from: domain,
  count: 1,
  policy_evaluated_dkim: "pass",
  policy_evaluated_spf: "pass",
  policy_evaluated_disposition: "none",
  dkim_domain: domain,
  dkim_result: "pass",
  spf_domain: `send.${domain}`,
  spf_result: "pass",
  source_ip: "192.0.2.1",
  host_name: "private.example"
};
const entry = (id, begin, end) => ({
  id,
  domain,
  external_id: `report-${id}`,
  organization_name: "example reporter",
  date_range_begin: begin,
  date_range_end: end
});
const weeks = [
  entry(1, "2026-09-28T00:00:00Z", "2026-10-04T23:59:59Z"),
  entry(2, "2026-10-05T00:00:00Z", "2026-10-11T23:59:59Z")
];
const json = (value, init = {}) =>
  new Response(JSON.stringify(value), { status: 200, headers: { "content-type": "application/json" }, ...init });
function fixture({ entries = weeks, records = [clean], meta, details = {}, subscription = { domain, reporting_uri: uri } } = {}) {
  return vi.fn(async (url, init) => {
    expect(url.startsWith("https://dmarc.postmarkapp.com/")).toBe(true);
    expect(init.redirect).toBe("error");
    expect(init.headers["X-Api-Token"]).toBe(options.token);
    const path = new URL(url).pathname;
    if (path === "/records/my") return json(subscription);
    if (path === "/records/my/reports") return json({ meta: meta ?? { total: entries.length, next: null }, entries });
    const item = entries.find((e) => path === `/records/my/reports/${e.id}`);
    if (!item) throw Error("unexpected URL");
    return json({ ...item, records, ...details[item.id] });
  });
}

describe("Postmark DMARC assessment", () => {
  it("returns only a coarse review after two complete, distinct clean UTC weeks", async () => {
    const fetcher = fixture();
    expect(await reviewPostmark({ ...options, fetcher })).toEqual({ status: "review", cleanWeeks: 2 });
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
  it("holds on missing coverage, empty traffic, and a report crossing weeks", async () => {
    expect(await reviewPostmark({ ...options, fetcher: fixture({ entries: [weeks[0]] }) })).toEqual({
      status: "insufficient",
      cleanWeeks: 1
    });
    expect(await reviewPostmark({ ...options, fetcher: fixture({ records: [] }) })).toEqual({
      status: "insufficient",
      cleanWeeks: 0
    });
    const crossing = [entry(3, "2026-10-04T23:00:00Z", "2026-10-05T00:59:59Z")];
    expect(await reviewPostmark({ ...options, fetcher: fixture({ entries: crossing }) })).toEqual({
      status: "insufficient",
      cleanWeeks: 0
    });
    const partial = [entry(4, "2026-09-27T23:00:00Z", "2026-10-04T23:59:59Z")];
    expect(await reviewPostmark({ ...options, fetcher: fixture({ entries: partial }) })).toEqual({
      status: "insufficient",
      cleanWeeks: 0
    });
  });
  it("does not extend coverage using empty or malformed report rows", async () => {
    const entries = [
      entry(3, "2026-09-28T00:00:00Z", "2026-09-30T23:59:59Z"),
      entry(4, "2026-10-01T00:00:00Z", "2026-10-04T23:59:59Z"),
      weeks[1]
    ];
    for (const records of [[], [{ ...clean, count: "1" }], [{ ...clean, dkim_domain: null }]]) {
      const result = await reviewPostmark({ ...options, fetcher: fixture({ entries, details: { 4: { records } } }) });
      expect(result).toEqual({ status: "insufficient", cleanWeeks: 1 });
    }
  });
  it("rejects normalized impossible timestamps and subsecond boundaries", async () => {
    const invalid = [
      entry(3, "2026-02-30T00:00:00Z", "2026-03-08T23:59:59Z"),
      entry(4, "2026-03-09T00:00:00Z", "2026-03-15T23:59:59Z")
    ];
    expect(
      await reviewPostmark({ ...options, now: new Date("2026-03-16T12:00:00Z"), fetcher: fixture({ entries: invalid }) })
    ).toEqual({ status: "insufficient", cleanWeeks: 0 });
    const fractional = [{ ...weeks[0], date_range_begin: "2026-09-28T00:00:00.001Z" }, weeks[1]];
    expect(await reviewPostmark({ ...options, fetcher: fixture({ entries: fractional }) })).toEqual({
      status: "insufficient",
      cleanWeeks: 0
    });
  });
  it("holds overlapping periods from the same reporter, while still investigating suspicious rows", async () => {
    const overlapping = { ...weeks[0], id: 3, external_id: "another-report", organization_name: "EXAMPLE REPORTER" };
    const entries = [...weeks, overlapping];
    expect(await reviewPostmark({ ...options, fetcher: fixture({ entries }) })).toEqual({ status: "insufficient", cleanWeeks: 1 });
    const details = { 3: { records: [{ ...clean, policy_evaluated_dkim: "fail", dkim_domain: null, dkim_result: null }] } };
    expect(await reviewPostmark({ ...options, fetcher: fixture({ entries, details }) })).toEqual({ status: "investigate", cleanWeeks: 0 });
  });
  it("allows overlapping periods from different reporters", async () => {
    const overlapping = { ...weeks[0], id: 3, external_id: "another-report", organization_name: "other reporter" };
    expect(await reviewPostmark({ ...options, fetcher: fixture({ entries: [...weeks, overlapping] }) })).toEqual({ status: "review", cleanWeeks: 2 });
  });
  it("investigates failures, different sources, and a mismatching selector without exposing details", async () => {
    for (const row of [
      { ...clean, dkim_result: "fail" },
      { ...clean, dkim_domain: "other.example" },
      { ...clean, policy_evaluated_spf: "fail" },
      { ...clean, dkim_selector: "other" },
      { ...clean, policy_evaluated_disposition: "reject" }
    ]) {
      expect(await reviewPostmark({ ...options, fetcher: fixture({ records: [row] }) })).toEqual({
        status: "investigate",
        cleanWeeks: 0
      });
    }
  });
  it("investigates evaluated failures with null raw fields as in the Postmark API example", async () => {
    const row = {
      header_from: domain,
      source_ip: "192.0.2.1",
      source_ip_version: 4,
      count: 1,
      policy_evaluated_spf: "fail",
      policy_evaluated_dkim: "fail",
      policy_evaluated_disposition: "none",
      policy_evaluated_reason_type: null,
      spf_domain: "other.example",
      spf_result: "pass",
      dkim_domain: null,
      dkim_result: null
    };
    expect(await reviewPostmark({ ...options, fetcher: fixture({ records: [row] }) })).toEqual({
      status: "investigate",
      cleanWeeks: 0
    });
    expect(
      await reviewPostmark({
        ...options,
        fetcher: fixture({ records: [{ ...clean, policy_evaluated_disposition: "reject", dkim_domain: null }] })
      })
    ).toEqual({ status: "investigate", cleanWeeks: 0 });
    expect(await reviewPostmark({ ...options, fetcher: fixture({ records: [{ ...clean, dkim_result: null }] }) })).toEqual({
      status: "insufficient",
      cleanWeeks: 0
    });
  });
  it("holds if a detail response differs from its listed report identity", async () => {
    for (const details of [{ 1: { external_id: "other" } }, { 1: { organization_name: "other" } }]) {
      expect(await reviewPostmark({ ...options, fetcher: fixture({ details }) })).toEqual({
        status: "insufficient",
        cleanWeeks: 0
      });
    }
  });
  it("holds on unknown fields or duplicate and truncated lists", async () => {
    expect(await reviewPostmark({ ...options, fetcher: fixture({ records: [{ ...clean, count: "1" }] }) })).toEqual({
      status: "insufficient",
      cleanWeeks: 0
    });
    expect(await reviewPostmark({ ...options, fetcher: fixture({ entries: [weeks[0], weeks[0]] }) })).toEqual({
      status: "insufficient",
      cleanWeeks: 0
    });
    expect(
      await reviewPostmark({
        ...options,
        fetcher: fixture({ entries: [weeks[0], { ...weeks[1], external_id: weeks[0].external_id }] })
      })
    ).toEqual({ status: "insufficient", cleanWeeks: 0 });
    expect(await reviewPostmark({ ...options, fetcher: fixture({ meta: { total: 3, next: null } }) })).toEqual({
      status: "insufficient",
      cleanWeeks: 0
    });
  });
  it("paginates using a validated numeric cursor and never follows next_url", async () => {
    const fetcher = vi.fn(async (url) => {
      const u = new URL(url);
      if (u.pathname === "/records/my") return json({ domain, reporting_uri: uri });
      if (u.pathname === "/records/my/reports") {
        return u.searchParams.has("after")
          ? json({ meta: { total: 2, next: null }, entries: [weeks[1]] })
          : json({ meta: { total: 2, next: 1, next_url: "https://evil.example/steal" }, entries: [weeks[0]] });
      }
      return json({ ...weeks.find((item) => u.pathname.endsWith(`/${item.id}`)), records: [clean] });
    });
    expect(await reviewPostmark({ ...options, fetcher })).toEqual({ status: "review", cleanWeeks: 2 });
    expect(fetcher.mock.calls.every(([url]) => url.startsWith("https://dmarc.postmarkapp.com/"))).toBe(true);
  });
  it("rejects missing configuration, mismatched subscription and transport failures without leaks", async () => {
    expect(await reviewPostmark({ ...options, token: "", fetcher: fixture() })).toEqual({
      status: "unconfigured",
      cleanWeeks: 0
    });
    expect(
      await reviewPostmark({
        ...options,
        fetcher: fixture({ subscription: { domain, reporting_uri: "mailto:re+another@dmarc.postmarkapp.com" } })
      })
    ).toEqual({ status: "unconfigured", cleanWeeks: 0 });
    expect(
      await reviewPostmark({
        ...options,
        fetcher: async () => {
          throw Error("private-token 192.0.2.1");
        }
      })
    ).toEqual({ status: "unavailable", cleanWeeks: 0 });
    expect(await reviewPostmark({ ...options, fetcher: async () => json({}, { status: 302 }) })).toEqual({
      status: "unavailable",
      cleanWeeks: 0
    });
    expect(
      await reviewPostmark({ ...options, fetcher: async () => new Response("{}", { headers: { "content-type": "text/plain" } }) })
    ).toEqual({ status: "unavailable", cleanWeeks: 0 });
  });
  it("bounds streamed data and times out a fetcher that ignores cancellation", async () => {
    const oversized = new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(1024 * 1024 + 1));
          controller.close();
        }
      }),
      { headers: { "content-type": "application/json" } }
    );
    expect(await reviewPostmark({ ...options, fetcher: async () => oversized })).toEqual({
      status: "unavailable",
      cleanWeeks: 0
    });
    vi.useFakeTimers();
    try {
      const result = reviewPostmark({ ...options, fetcher: () => new Promise(() => {}) });
      await vi.advanceTimersByTimeAsync(5000);
      expect(await result).toEqual({ status: "unavailable", cleanWeeks: 0 });
    } finally {
      vi.useRealTimers();
    }
  });
});
