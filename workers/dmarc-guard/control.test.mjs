// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { runGuard } from "./control.mjs";
import { completedUtcWeeks } from "../../scripts/observability/postmark.mjs";

const now = Date.parse("2026-10-05T15:15:00Z");
const modifiedAt = Date.parse("2026-09-01T00:00:00Z");
const uri = "mailto:re+fixture@dmarc.postmarkapp.com";
const initial = { policy: "none", modifiedAt, content: `v=DMARC1; p=none; rua=${uri}`, reportingUri: uri };
function database() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
  const db = {
    prepare(query) {
      return {
        bind(...params) {
          return {
            async run() {
              return { meta: { changes: Number(sql.prepare(query).run(...params).changes) } };
            },
            async first() {
              return sql.prepare(query).get(...params) ?? null;
            },
            async all() {
              return { results: sql.prepare(query).all(...params) };
            }
          };
        },
        async first() {
          return sql.prepare(query).get() ?? null;
        },
        async all() {
          return { results: sql.prepare(query).all() };
        }
      };
    }
  };
  return { db, sql };
}
function receipts(sql, record, time = now) {
  for (const [start] of completedUtcWeeks(new Date(time)))
    for (const kind of ["verification", "receipt", "owner"])
      sql
        .prepare("INSERT INTO guard_receipts VALUES(?,?,?,?,?)")
        .run(record.modifiedAt, record.policy, start, kind, start + 1000);
}
function fixture() {
  const { db, sql } = database();
  let current = initial;
  const review = vi.fn(async () => ({ status: "review", cleanWeeks: 2 }));
  const change = vi.fn(async (previous, next) => {
    expect(previous).toEqual(current);
    const content =
      previous.content.replace(`p=${previous.policy}`, `p=${next}`) +
      (previous.policy === "none" && !previous.content.includes("sp=") ? "; sp=none" : "");
    current = { ...previous, policy: next, modifiedAt: previous.modifiedAt + 1, content };
    return current;
  });
  return {
    db,
    sql,
    review,
    change,
    get current() {
      return current;
    },
    run(overrides = {}) {
      return runGuard({ db, now, armed: true, record: current, review, change, ...overrides });
    }
  };
}

describe("private scheduled guard", () => {
  it("is inert when disarmed and outside its promotion window", async () => {
    const f = fixture();
    expect(await f.run({ armed: false })).toEqual({ status: "disarmed", policy: null });
    expect(await f.run({ now: now - 3600000 })).toEqual({ status: "idle", policy: "none" });
    expect(f.review).not.toHaveBeenCalled();
    expect(f.change).not.toHaveBeenCalled();
  });
  it("promotes once with complete independent evidence and preserves implicit subdomains", async () => {
    const f = fixture();
    receipts(f.sql, initial);
    expect(await f.run()).toEqual({ status: "promoted", policy: "quarantine" });
    expect(f.current.content).toContain("sp=none");
    expect(await f.run()).toEqual({ status: "blocked", policy: "quarantine" });
    expect(f.change).toHaveBeenCalledTimes(1);
    const state = f.sql.prepare("SELECT * FROM guard_state").get();
    expect(JSON.stringify(state)).not.toContain(uri);
  });
  it("requires two full weeks after the record modification, successful review and all receipts", async () => {
    const f = fixture();
    receipts(f.sql, initial);
    expect(await f.run({ review: async () => ({ status: "investigate", cleanWeeks: 2 }) })).toEqual({
      status: "blocked",
      policy: "none"
    });
    f.sql.exec("DELETE FROM guard_receipts WHERE kind='owner'");
    expect(await f.run()).toEqual({ status: "blocked", policy: "none" });
    const other = fixture(),
      recent = { ...initial, modifiedAt: completedUtcWeeks(new Date(now))[0][0] };
    receipts(other.sql, recent);
    expect(await other.run({ record: recent })).toEqual({ status: "blocked", policy: "none" });
    expect(f.change).not.toHaveBeenCalled();
  });
  it("rolls back only an owned stage after one fresh confirmed incident, then locks", async () => {
    const f = fixture();
    receipts(f.sql, initial);
    await f.run();
    const owned = f.current;
    f.sql
      .prepare("INSERT INTO guard_incidents VALUES(?,?,?,?,?,1)")
      .run("incident", owned.policy, owned.modifiedAt, now, "operator_confirmed_delivery_disruption");
    expect(await f.run()).toEqual({ status: "rolled_back", policy: "none" });
    expect(await f.run()).toEqual({ status: "locked", policy: "none" });
    expect(f.change).toHaveBeenCalledTimes(2);
  });
  it("blocks stale or unowned incidents and detected DNS drift", async () => {
    const f = fixture();
    receipts(f.sql, initial);
    await f.run();
    const owned = f.current;
    f.sql
      .prepare("INSERT INTO guard_incidents VALUES(?,?,?,?,?,1)")
      .run("incident", owned.policy, owned.modifiedAt, now - 3600001, "operator_confirmed_delivery_disruption");
    expect(await f.run()).toEqual({ status: "blocked", policy: "quarantine" });
    expect(await f.run({ record: { ...owned, content: owned.content + "; fo=1" } })).toEqual({
      status: "drift",
      policy: "quarantine"
    });
    expect(f.change).toHaveBeenCalledTimes(1);
  });
  it("leaves a durable lock after an ambiguous write and never retries it", async () => {
    const f = fixture();
    receipts(f.sql, initial);
    expect(
      await f.run({
        change: async () => {
          throw Error("unknown outcome");
        }
      })
    ).toEqual({ status: "error", policy: "none" });
    expect(await f.run()).toEqual({ status: "locked", policy: "none" });
    expect(f.change).not.toHaveBeenCalled();
  });
  it("atomically admits only one concurrent promotion", async () => {
    const f = fixture();
    receipts(f.sql, initial);
    const results = await Promise.all([f.run(), f.run()]);
    expect(results.filter((result) => result.status === "promoted")).toHaveLength(1);
    expect(f.change).toHaveBeenCalledTimes(1);
  });
  it("accepts quoted TXT and preserves a trailing semicolon while adding sp=none", async () => {
    const f = fixture(),
      quoted = { ...initial, content: `"${initial.content};"` };
    receipts(f.sql, quoted);
    const change = vi.fn(async (previous, next) => ({
      ...previous,
      policy: next,
      modifiedAt: previous.modifiedAt + 1,
      content: previous.content.replace("p=none", "p=quarantine").replace(/;"$/, '; sp=none;"')
    }));
    expect(await f.run({ record: quoted, change })).toEqual({ status: "promoted", policy: "quarantine" });
    expect(change).toHaveBeenCalledTimes(1);
  });
  it("rolls back for multiple independently confirmed fresh incidents", async () => {
    const f = fixture();
    receipts(f.sql, initial);
    await f.run();
    const owned = f.current;
    const insert = f.sql.prepare("INSERT INTO guard_incidents VALUES(?,?,?,?,?,1)");
    insert.run("first", owned.policy, owned.modifiedAt, now - 30 * 60 * 1000, "confirmed_sender_auth_loss");
    insert.run("second", owned.policy, owned.modifiedAt, now, "operator_confirmed_delivery_disruption");
    expect(await f.run()).toEqual({ status: "rolled_back", policy: "none" });
    expect(await f.run()).toEqual({ status: "locked", policy: "none" });
  });
  it("rejects a promotion that would change implicit subdomain enforcement", async () => {
    const f = fixture();
    receipts(f.sql, initial);
    const change = vi.fn(async (previous) => ({
      ...previous,
      policy: "quarantine",
      modifiedAt: previous.modifiedAt + 1,
      content: previous.content.replace("p=none", "p=quarantine")
    }));
    expect(await f.run({ change })).toEqual({ status: "locked", policy: "none" });
    expect(await f.run()).toEqual({ status: "locked", policy: "none" });
  });
  it("refuses an unknown previously deployed enforcement stage", async () => {
    const f = fixture(),
      unknown = { ...initial, policy: "quarantine", content: initial.content.replace("p=none", "p=quarantine") };
    f.sql
      .prepare("INSERT INTO guard_incidents VALUES(?,?,?,?,?,1)")
      .run("incident", unknown.policy, unknown.modifiedAt, now, "confirmed_sender_auth_loss");
    expect(await f.run({ record: unknown })).toEqual({ status: "blocked", policy: "quarantine" });
    expect(f.change).not.toHaveBeenCalled();
  });
  it("checks a second full stage before promoting to reject", async () => {
    const f = fixture();
    receipts(f.sql, initial);
    await f.run();
    const later = now + 3 * 7 * 24 * 60 * 60 * 1000;
    receipts(f.sql, f.current, later);
    expect(await f.run({ now: later })).toEqual({ status: "promoted", policy: "reject" });
    expect(f.change).toHaveBeenCalledTimes(2);
  });

  it("blocks if an incident appears while the review is in progress", async () => {
    const f = fixture();
    receipts(f.sql, initial);
    const review = async () => {
      f.sql
        .prepare("INSERT INTO guard_incidents VALUES(?,?,?,?,?,1)")
        .run("incident", "none", modifiedAt, now, "confirmed_sender_auth_loss");
      return { status: "review", cleanWeeks: 2 };
    };
    expect(await f.run({ review })).toEqual({ status: "blocked", policy: "none" });
    expect(f.change).not.toHaveBeenCalled();
  });
  it("never retries after a write when the state update fails", async () => {
    const f = fixture();
    receipts(f.sql, initial);
    const broken = {
      prepare(query) {
        if (query.startsWith("UPDATE guard_state SET policy=")) throw Error("D1 write failed");
        return f.db.prepare(query);
      }
    };
    expect(await f.run({ db: broken })).toEqual({ status: "error", policy: "none" });
    expect(await f.run()).toEqual({ status: "locked", policy: "quarantine" });
    expect(f.change).toHaveBeenCalledTimes(1);
  });
  it("enforces unique private receipts and rejects stale receipt timestamps", async () => {
    const f = fixture();
    receipts(f.sql, initial);
    expect(() => receipts(f.sql, initial)).toThrow();
    f.sql.prepare("UPDATE guard_receipts SET verified_at=week_start-1 WHERE kind='owner'").run();
    expect(await f.run()).toEqual({ status: "blocked", policy: "none" });
    expect(f.change).not.toHaveBeenCalled();
  });
});
