// @vitest-environment node
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { publishWeekly, readWeekly, weeklyDue } from "./weekly.mjs";
import service from "./status.mjs";
import { collectHistory, historyReview } from "./history.mjs";

const now = Date.parse("2026-10-12T12:00:00Z");
const domain = "mail.nicolasmgioanni.dev";
const uri = "mailto:re+fixture@dmarc.postmarkapp.com";
const record = {
  policy: "none",
  modifiedAt: Date.parse("2026-09-01T00:00:00Z"),
  content: `v=DMARC1; p=none; rua=${uri}`,
  reportingUri: uri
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
  external_id: `private-report-${id}`,
  organization_name: "private-reporter",
  date_range_begin: begin,
  date_range_end: end
});
const entries = [
  entry(1, "2026-09-28T00:00:00Z", "2026-10-04T23:59:59Z"),
  entry(2, "2026-10-05T00:00:00Z", "2026-10-11T23:59:59Z")
];
function database() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(new URL("./history.sql", import.meta.url), "utf8"));
  sqlite.exec(readFileSync(new URL("./weekly.sql", import.meta.url), "utf8"));
  return {
    sqlite,
    prepare(sql) {
      let args = [];
      return {
        bind(...values) {
          args = values;
          return this;
        },
        async run() {
          return sqlite.prepare(sql).run(...args);
        },
        async first() {
          return sqlite.prepare(sql).get(...args) ?? null;
        }
      };
    }
  };
}
function provider(items = entries, rows = [row]) {
  const calls = [];
  const fetcher = async (address, options) => {
    const url = new URL(address);
    calls.push(url);
    expect(options.redirect).toBe("manual");
    let body;
    if (url.pathname === "/records/my") body = { domain, reporting_uri: uri };
    else if (url.pathname === "/records/my/reports") {
      const after = Number(url.searchParams.get("after") || 0),
        page = items.filter((e) => e.id > after).slice(0, 50);
      body = {
        meta: { total: items.length, next: items.length > after + page.length ? page.at(-1).id : null },
        entries: page
      };
    } else body = { ...items.find((e) => url.pathname.endsWith(`/${e.id}`)), records: rows };
    return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  };
  return { fetcher, calls };
}
const collect = (db, f, time = now, r = record) =>
  collectHistory({ db, record: r, now: time, token: "private-token", fetcher: f.fetcher });
const review = (db, time = now, r = record) => historyReview({ db, record: r, now: time });
async function seed(db, rows = [row]) {
  // Daily complete sweeps establish uninterrupted coverage of both weeks.
  for (let day = 15; day >= 0; day--) {
    const time = now - day * 86400000;
    const available = entries.filter((e) => Date.parse(e.date_range_end) + 1000 <= time);
    expect(await collect(db, provider(available, rows), time)).toBe("complete");
  }
}

describe("private incremental report history", () => {
  it("uses SQLite, stores sanitized evidence and enforces freshness and record identity", async () => {
    const db = database(),
      f = provider();
    await seed(db);
    expect(await review(db)).toEqual({ status: "review", cleanWeeks: 2 });
    expect(await collect(db, f, now + 900000)).toBe("throttled");
    expect(await review(db, now + 86400001)).toEqual({ status: "insufficient", cleanWeeks: 0 });
    expect(await review(db, now, { ...record, modifiedAt: now })).toEqual({ status: "insufficient", cleanWeeks: 0 });
    const stored = db.sqlite.prepare("SELECT data FROM guard_report_history").get().data;
    expect(stored).not.toContain("private-report");
    expect(stored).not.toContain("private-reporter");
    expect(stored).not.toContain(domain);
    expect(stored).not.toContain(uri);
  });
  it("shows one complete monitored week without crediting pre-monitoring history", async () => {
    const db = database();
    for (let day = 8; day >= 0; day--) {
      const time = now - day * 86400000;
      const available = entries.filter((e) => Date.parse(e.date_range_end) + 1000 <= time);
      expect(await collect(db, provider(available), time)).toBe("complete");
    }
    expect(await review(db)).toEqual({ status: "insufficient", cleanWeeks: 1 });
  });
  it("paginates details across invocations, holding until complete within the call budget", async () => {
    const db = database();
    const items = Array.from({ length: 18 }, (_, i) =>
      entry(
        i + 1,
        i < 9 ? "2026-09-28T00:00:00Z" : "2026-10-05T00:00:00Z",
        i < 9 ? "2026-10-04T23:59:59Z" : "2026-10-11T23:59:59Z"
      )
    );
    const f = provider(items);
    expect(await collect(db, f)).toBe("collecting");
    expect(await review(db)).toEqual({ status: "insufficient", cleanWeeks: 0 });
    expect(f.calls.length).toBeLessThan(37);
    expect(await collect(db, f, now + 900000)).toBe("collecting");
    expect(await collect(db, f, now + 1800000)).toBe("complete");
    // Overlapping reports from one organization cannot be used as coverage.
    expect(await review(db, now + 1800000)).toEqual({ status: "insufficient", cleanWeeks: 0 });
  });
  it("fails closed on suspect, unknown, overlap, errors and stale gaps", async () => {
    const suspectDb = database();
    await seed(suspectDb, [{ ...row, policy_evaluated_dkim: "fail" }]);
    expect(await review(suspectDb)).toEqual({ status: "investigate", cleanWeeks: 0 });
    const unknownDb = database();
    expect(await collect(unknownDb, provider(entries, [{ ...row, count: 0 }]))).toBe("complete");
    expect(await review(unknownDb)).toEqual({ status: "insufficient", cleanWeeks: 0 });
    const db = database(),
      f = provider();
    await collect(db, f);
    expect(await collectHistory({ db, record, now: now + 21600000, token: "", fetcher: f.fetcher })).toBe(
      "unavailable"
    );
    expect(await review(db, now + 21600000)).toEqual({ status: "insufficient", cleanWeeks: 0 });
    expect(await collect(db, provider(), now + 86400001)).toBe("complete");
    expect(await review(db, now + 86400001)).toEqual({ status: "insufficient", cleanWeeks: 0 });
  });
  it("rejects duplicate and partial pages, and rejects a changed report identity", async () => {
    const duplicateDb = database();
    expect(await collect(duplicateDb, provider([entries[0], entries[0]]))).toBe("unavailable");
    const incompleteDb = database();
    const partial = {
      fetcher: async (address) => {
        const url = new URL(address);
        const value =
          url.pathname === "/records/my"
            ? { domain, reporting_uri: uri }
            : { meta: { total: 2, next: null }, entries: [entries[0]] };
        return new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
      }
    };
    expect(await collect(incompleteDb, partial)).toBe("unavailable");
    const db = database();
    await seed(db);
    const reused = [entries[0], { ...entries[1], external_id: "different" }];
    expect(await collect(db, provider(reused), now + 21600000)).toBe("unavailable");
    expect(await review(db, now + 21600000)).toEqual({ status: "insufficient", cleanWeeks: 0 });
  });
  it("requires observed time under the exact policy and disallows crossing-week coverage", async () => {
    const db = database();
    expect(await collect(db, provider())).toBe("complete");
    expect(await review(db)).toEqual({ status: "insufficient", cleanWeeks: 0 });
    const drift = { ...record, content: record.content.replace("p=none", "p=reject") };
    expect(await review(db, now, drift)).toEqual({ status: "investigate", cleanWeeks: 0 });
    const crossed = database();
    await seed(crossed);
    const raw = JSON.parse(crossed.sqlite.prepare("SELECT data FROM guard_report_history").get().data);
    raw.reports[0].end += 1000;
    crossed.sqlite.prepare("UPDATE guard_report_history SET data = ?").run(JSON.stringify(raw));
    expect(await review(crossed)).toEqual({ status: "insufficient", cleanWeeks: 0 });
  });
  it("blocks concurrent collectors and prevents a failed sweep from reusing prior evidence", async () => {
    const db = database(),
      f = provider();
    await collect(db, f);
    db.sqlite.prepare("UPDATE guard_report_history SET lease = 'other', lease_until = ?").run(now + 300000);
    expect(await collect(db, f)).toBe("busy");
    expect(await review(db)).toEqual({ status: "insufficient", cleanWeeks: 0 });
    db.sqlite.prepare("UPDATE guard_report_history SET lease = NULL, lease_until = 0").run();
    expect(
      await collect(
        db,
        {
          fetcher: async () => {
            throw Error("private");
          }
        },
        now + 21600000
      )
    ).toBe("unavailable");
    expect(await review(db, now + 21600000)).toEqual({ status: "insufficient", cleanWeeks: 0 });
  });
});

describe("private Cloudflare weekly DMARC report", () => {
  const due = Date.parse("2026-10-12T13:17:00Z");
  const monday = Date.parse("2026-10-12T00:00:00Z");
  const get = (db, path = "/v1/weekly", method = "GET") =>
    service.fetch(new Request("https://guard.internal" + path, { method }), { GUARD_DB: db });

  it("publishes once at 09:17 New York and projects just the approved fields over the private binding", async () => {
    const db = database();
    await seed(db);
    expect(await publishWeekly({ db, record, now: due - 1 })).toBe("early");
    expect(await weeklyDue(db, due)).toBe(true);
    expect(await publishWeekly({ db, record, now: due })).toBe("waiting");
    expect(await collectHistory({ db, record, now: due, weekly: true, token: "fixture", fetcher: provider().fetcher })).toBe("complete");
    expect(await publishWeekly({ db, record, now: due })).toBe("published");
    expect(await weeklyDue(db, due + 60000)).toBe(false);
    expect(await publishWeekly({ db, record, now: due + 60000 })).toBe("current");
    const expected = {
      version: 1, at: due / 1000, periodEnd: monday / 1000, sourceAt: due / 1000,
      policy: "none", status: "review", cleanWeeks: 2
    };
    expect(await readWeekly(db, due)).toEqual(expected);
    expect(await readWeekly(db, due - 1)).toBeNull();
    expect(await readWeekly(db, due + 7 * 86400000 - 1)).toEqual(expected);
    expect(await readWeekly(db, due + 7 * 86400000)).toBeNull();
    const clock = vi.spyOn(Date, "now").mockReturnValue(due);
    try {
      const res = await get(db);
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
      expect(await res.json()).toEqual(expected);
      expect((await get(db, "/v1/weekly?debug=1")).status).toBe(404);
      expect((await get(db, "/v1/weekly", "POST")).status).toBe(404);
      expect((await get(database())).status).toBe(503);
      clock.mockReturnValue(due + 7 * 86400000);
      expect((await get(db)).status).toBe(503);
    } finally {
      clock.mockRestore();
    }
  });

  it("retries a missed publication and distinguishes empty results from a failed or partial sweep", async () => {
    const db = database();
    const late = Date.parse("2026-12-25T00:00:00Z");
    expect(await publishWeekly({ db, record, now: late })).toBe("waiting");
    expect(await collect(db, provider([]), late)).toBe("complete");
    expect(await publishWeekly({ db, record: { ...record, modifiedAt: 2 }, now: late })).toBe("waiting");
    expect(await publishWeekly({ db, record, now: late + 86400001 })).toBe("waiting");
    db.sqlite.exec("UPDATE guard_report_history SET lease='active'");
    expect(await publishWeekly({ db, record, now: late })).toBe("waiting");
    db.sqlite.exec("UPDATE guard_report_history SET lease=NULL");
    await Promise.all([0, 1].map((n) => publishWeekly({ db, record, now: late + n })));
    expect(await readWeekly(db, late)).toMatchObject({ status: "insufficient", cleanWeeks: 0 });
    const winter = Date.parse("2026-12-28T14:17:00Z");
    expect(await publishWeekly({ db, record, now: winter - 1 })).toBe("early");
    expect(await collect(db, provider([]), winter)).toBe("complete");
    expect(await publishWeekly({ db, record, now: winter })).toBe("published");
    expect(await readWeekly(db, winter)).toMatchObject({ at: winter / 1000, status: "insufficient" });
  });

  it("never grants clean credit for suspect reports or an unfinished collection", async () => {
    const db = database();
    await seed(db, [{ ...row, policy_evaluated_dkim: "fail", policy_evaluated_spf: "fail" }]);
    const reports = provider(entries, [{ ...row, policy_evaluated_dkim: "fail", policy_evaluated_spf: "fail" }]);
    expect(await collectHistory({ db, record, now: due, weekly: true, token: "fixture", fetcher: reports.fetcher })).toBe("complete");
    expect(await publishWeekly({ db, record, now: due })).toBe("published");
    expect(await readWeekly(db, due)).toMatchObject({ status: "investigate", cleanWeeks: 0 });
    const pending = database();
    await seed(pending);
    pending.sqlite.exec("UPDATE guard_report_history SET data=json_set(data,'$.pending',json('{}'))");
    expect(await publishWeekly({ db: pending, record, now: due })).toBe("waiting");
    expect(await readWeekly(pending, due)).toBeNull();
  });
});
