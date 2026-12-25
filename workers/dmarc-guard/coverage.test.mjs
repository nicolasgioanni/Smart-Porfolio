// @vitest-environment node
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { coverage } from "./coverage.mjs";
import service from "./status.mjs";

const day = 86400000;
const now = Date.parse("2026-12-25T01:22:00Z");
function fixture() {
  function db(...names) {
    const sql = new DatabaseSync(":memory:");
    for (const n of names) sql.exec(readFileSync(new URL("./" + n + ".sql", import.meta.url), "utf8"));
    return {
      sql,
      prepare(q) {
        const st = sql.prepare(q);
        let args = [];
        return {
          bind(...a) {
            args = a;
            return this;
          },
          async first() {
            return st.get(...args);
          },
          async all() {
            return { results: st.all(...args) };
          }
        };
      }
    };
  }
  const env = { GUARD_DB: db("history", "schema"), EVIDENCE_DB: db("delivery", "external"), INBOX_DB: db("inbox") };
  const guard = env.GUARD_DB.sql;
  guard.prepare("INSERT INTO guard_state VALUES(1,'none',?,'record',NULL,0,'ready')").run(now - 23 * day);
  const store = (overrides = {}) =>
    guard.prepare("INSERT OR REPLACE INTO guard_report_history(singleton,data) VALUES(1,?)").run(
      JSON.stringify({
        version: 1,
        modifiedAt: now - 23 * day,
        since: now - 20 * day,
        completed: now,
        pending: null,
        record: "record",
        reports: [],
        ...overrides
      })
    );
  store();
  const delivery = (at, kind = "probe") =>
    env.EVIDENCE_DB.sql
      .prepare("INSERT INTO external_mail VALUES(?,?,?, ?,?,NULL)")
      .run(kind, Math.floor(at / day), at, "a".repeat(64), at);
  return { env, store, delivery };
}

describe("Private DMARC evidence", () => {
  it("requires confirmed external delivery plus a completed sweep after the full grace period", async () => {
    const { env, store, delivery } = fixture();
    expect(await coverage(env, now)).toMatchObject({
      gap: "no_traffic",
      external: "none",
      reports: 0,
      eligibleWeeks: 2
    });
    delivery(now - 2 * day);
    store({ completed: now - 1 });
    expect((await coverage(env, now)).gap).toBe("waiting");
    store();
    expect(await coverage(env, now)).toMatchObject({ gap: "overdue", external: "delivered" });
    store({
      reports: [
        { begin: now - 3 * day, end: now - 2 * day + 1, state: "suspect" },
        { begin: now - 2 * day, end: now - day, state: "unknown" }
      ]
    });
    expect(await coverage(env, now)).toMatchObject({ gap: "covered", issues: 1, unknown: 1, reports: 2 });
  });
  it("never treats expired, interrupted or missing collections as zero or alertable", async () => {
    const { env, store, delivery } = fixture();
    delivery(now - 3 * day);
    for (const bad of [{ pending: {} }, { record: "changed" }, { completed: now + 1 }, { reports: [{}] }]) {
      store(bad);
      expect(await coverage(env, now)).toMatchObject({ gap: "unavailable", reports: null });
    }
    store({ completed: now - day - 1 });
    expect((await coverage(env, now)).gap).toBe("unavailable");
    store({ since: now - 10000 });
    expect(await coverage(env, now)).toMatchObject({ gap: "no_traffic", eligibleWeeks: 0 });
  });
  it("keeps alerts and advisory reports out of the count and never discloses identifiers", async () => {
    const { env, delivery } = fixture();
    delivery(now - 3 * day, "alert");
    env.INBOX_DB.sql
      .prepare("INSERT INTO inbox_reports VALUES(?,'lab.nicolasmgioanni.dev',?,3,1)")
      .run("b".repeat(64), now - 1000);
    env.INBOX_DB.sql
      .prepare("INSERT INTO inbox_reports VALUES(?,'nicolasmgioanni.dev',?,2,0)")
      .run("c".repeat(64), now - 15 * day);
    const view = await coverage(env, now);
    expect(view).toMatchObject({
      gap: "no_traffic",
      external: "none",
      reports: 0,
      alertAt: (now - 3 * day) / 1000,
      inbox: { lab: { reports: 1, messages: 3, failures: 1 }, root: { reports: 0 } }
    });
    expect(JSON.stringify(view)).not.toMatch(/aaaaaaa|bbbbbbb|nicolasmgioanni/);
    const url = "https://guard.internal/v1/coverage";
    for (const r of [
      new Request(url + "?extra"),
      new Request(url, { method: "POST" }),
      new Request("https://example.com/v1/coverage")
    ])
      expect((await service.fetch(r, env)).status).toBe(404);
    const result = await service.fetch(new Request(url), env);
    expect(result.status).toBe(200);
    expect(result.headers.get("Cache-Control")).toContain("no-store");
  });
  it("distinguishes normal contact delivery, bounces and internal tests", async () => {
    const { env } = fixture();
    const db = env.EVIDENCE_DB.sql;
    db.prepare("INSERT INTO guard_sends VALUES(?,'verification',?,1)").run("a".repeat(64), now - 3 * day);
    db.prepare("INSERT INTO guard_delivery_events VALUES(?,?,?,'delivered')").run(
      "b".repeat(64),
      "a".repeat(64),
      now - 3 * day
    );
    expect((await coverage(env, now)).gap).toBe("no_traffic");
    db.exec("UPDATE guard_sends SET probe=0");
    expect((await coverage(env, now)).gap).toBe("overdue");
    db.exec("UPDATE guard_delivery_events SET outcome='bounce'");
    expect((await coverage(env, now)).gap).toBe("no_traffic");
  });
});
