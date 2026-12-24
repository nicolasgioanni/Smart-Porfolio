import { describe, expect, it, vi } from "vitest";
import { changePolicy, readRecord } from "./dns.mjs";

const env = { CF_ZONE_ID: "a".repeat(32), CF_RECORD_ID: "b".repeat(32), CF_DNS_TOKEN: "fixture_token_123456789" };
const name = "_dmarc.mail.nicolasmgioanni.dev";
const base = "v=DMARC1; p=none; rua=mailto:re+fixture@dmarc.postmarkapp.com";
const record = (content = base, modified_on = "2026-10-05T00:00:00.000Z") => ({
  id: env.CF_RECORD_ID,
  zone_id: env.CF_ZONE_ID,
  name,
  type: "TXT",
  content,
  modified_on
});
const envelope = (r = record()) => ({
  success: true,
  result: [r],
  result_info: { page: 1, total_pages: 1, count: 1, total_count: 1 }
});
function fixture(initial = record()) {
  let current = initial;
  return vi.fn(async (url, options) => {
    expect(new URL(url).origin).toBe("https://api.cloudflare.com");
    expect(options.redirect).toBe("manual");
    expect(options.headers.Authorization).toBe(`Bearer ${env.CF_DNS_TOKEN}`);
    if (options.method === "PATCH") {
      const body = JSON.parse(options.body);
      expect(Object.keys(body)).toEqual(["content"]);
      current = { ...current, content: body.content, modified_on: "2026-10-06T00:00:00.000Z" };
      return Response.json({ success: true, result: current });
    }
    const parsed = new URL(url);
    expect(parsed.pathname).toBe(`/client/v4/zones/${env.CF_ZONE_ID}/dns_records`);
    expect(Object.fromEntries(parsed.searchParams)).toEqual({ type: "TXT", name, page: "1", per_page: "100" });
    return Response.json(envelope(current));
  });
}
const invalid = async (fn) => {
  try {
    await fn();
    throw new Error("expected failure");
  } catch (error) {
    expect(error.message).toBe("DMARC DNS operation unavailable");
  }
};

describe("Cloudflare DMARC adapter", () => {
  it.each([base, `"${base}"`, `${base}; sp=none`, `${base};`])(
    "reads only the pinned record and preserves exact content",
    async (content) => {
      const fetcher = fixture(record(content));
      expect(await readRecord(env, fetcher)).toEqual({
        policy: "none",
        reportingUri: "mailto:re+fixture@dmarc.postmarkapp.com",
        modifiedAt: Date.parse("2026-10-05T00:00:00Z"),
        content
      });
    }
  );
  it("adds a child policy on tightening and can restore the exact before-image", async () => {
    const fetcher = fixture();
    const before = await readRecord(env, fetcher);
    const after = await changePolicy(env, before, "quarantine", fetcher);
    expect(after.content).toBe(base.replace("p=none", "p=quarantine") + "; sp=none");
    expect(fetcher).toHaveBeenCalledTimes(4);
    // A new fixture gives the second mutation a later provider timestamp.
    const rollback = fixture(record(after.content, "2026-10-05T00:00:00.000Z"));
    const prior = await readRecord(env, rollback);
    expect((await changePolicy(env, prior, "none", rollback, base)).content).toBe(base);
  });
  it("changes only the policy for adjacent steps with a pinned child policy", async () => {
    const content = `"${base.replace("p=none", "p=quarantine")}; adkim=r; aspf=r; sp=none"`;
    const fetcher = fixture(record(content));
    const before = await readRecord(env, fetcher);
    expect((await changePolicy(env, before, "reject", fetcher)).content).toBe(
      content.replace("p=quarantine", "p=reject")
    );
  });
  it("rejects invalid identities before any request", async () => {
    const fetcher = vi.fn();
    for (const bad of [{ CF_ZONE_ID: "../bad" }, { CF_RECORD_ID: "B".repeat(32) }, { CF_DNS_TOKEN: "bad\nsecret" }]) {
      await invalid(() => readRecord({ ...env, ...bad }, fetcher));
    }
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("rejects duplicate, paged, wrong-identity or malformed records", async () => {
    const variants = [
      { ...envelope(), result: [record(), record()] },
      { ...envelope(), result_info: { page: 1, total_pages: 2, count: 1, total_count: 2 } },
      envelope({ ...record(), id: "c".repeat(32) }),
      envelope({ ...record(), zone_id: "c".repeat(32) }),
      envelope({ ...record(), name: `other.${name}` }),
      envelope({ ...record(), type: "CNAME" }),
      envelope({ ...record(), modified_on: "2026-02-30T00:00:00Z" }),
      ...[
        `${base}; p=none`,
        `${base}; pct=100`,
        `${base}; adkim=s`,
        `${base}; sp=reject`,
        base.replace("p=none", "p=reject"),
        `${base}; rua=mailto:secret@example.org`,
        `${base};;`
      ].map((content) => envelope(record(content)))
    ];
    for (const data of variants) await invalid(() => readRecord(env, async () => Response.json(data)));
  });
  it("rejects redirects, unbounded bodies, errors and sanitizes provider exceptions", async () => {
    for (const fetcher of [
      async () => new Response(null, { status: 302, headers: { location: "https://secret.invalid" } }),
      async () => new Response("{}", { headers: { "content-type": "application/json", "content-length": "65537" } }),
      async () => new Response("x".repeat(65537), { headers: { "content-type": "application/json" } }),
      async () => Response.json({ success: false, errors: ["SECRET"] }),
      async () => {
        throw new Error("SECRET");
      }
    ])
      await invalid(() => readRecord(env, fetcher));
  });
  it("times out when fetch ignores abort", async () => {
    vi.useFakeTimers();
    try {
      const pending = invalid(() => readRecord(env, () => new Promise(() => {})));
      await vi.advanceTimersByTimeAsync(5001);
      await pending;
    } finally {
      vi.useRealTimers();
    }
  });
  it("refuses concurrent edits and forbidden transitions before PATCH", async () => {
    const fetcher = fixture();
    const before = await readRecord(env, fetcher);
    await invalid(() => changePolicy(env, { ...before, modifiedAt: before.modifiedAt - 1 }, "quarantine", fetcher));
    await invalid(() => changePolicy(env, { ...before, content: `${base}; sp=none` }, "quarantine", fetcher));
    await invalid(() => changePolicy(env, before, "reject", fetcher));
    expect(fetcher.mock.calls.every(([, options]) => options.method === "GET")).toBe(true);
  });
  it("rejects a forged rollback image or restore on a forward transition", async () => {
    const content = `${base.replace("p=none", "p=quarantine")}; sp=none`;
    const fetcher = fixture(record(content));
    const before = await readRecord(env, fetcher);
    await invalid(() => changePolicy(env, before, "none", fetcher, base.replace("fixture", "attacker")));
    await invalid(() => changePolicy(env, before, "reject", fetcher, content.replace("p=quarantine", "p=reject")));
    expect(fetcher.mock.calls.every(([, options]) => options.method === "GET")).toBe(true);
  });
  it("requires the PATCH and readback to agree on updated content and timestamp", async () => {
    const initial = record();
    let calls = 0;
    const fetcher = vi.fn(async (_url, options) => {
      calls++;
      if (options.method === "PATCH")
        return Response.json({
          success: true,
          result: record(`${base.replace("p=none", "p=quarantine")}; sp=none`, "2026-10-06T00:00:00Z")
        });
      return Response.json(envelope(initial));
    });
    const before = await readRecord(env, fetcher);
    await invalid(() => changePolicy(env, before, "quarantine", fetcher));
    expect(calls).toBe(4);
  });
});
