// @vitest-environment node
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { completedUtcWeeks } from "../../scripts/observability/postmark.mjs";
import { examine, publishStatus } from "./evidence.mjs";
import { pruneDeliveryEvidence } from "./delivery.mjs";
import { runGuard } from "./control.mjs";
import { hashRecord } from "./identity.mjs";
import { acceptProbe, fingerprint, mailbox } from "./mailbox.mjs";
import status from "./status.mjs";

const HOUR = 3600000;
const DAY = 24 * HOUR;
const uri = "mailto:re+fixture@dmarc.postmarkapp.com";
const from = "contact@mail.nicolasmgioanni.dev";
const kinds = ["verification", "receipt", "owner"];
const auth =
  "mx.cloudflare.net; dkim=pass header.d=mail.nicolasmgioanni.dev header.s=resend; spf=pass smtp.mailfrom=bounce@send.mail.nicolasmgioanni.dev; dmarc=pass header.from=mail.nicolasmgioanni.dev";
const baseRecord = {
  policy: "none",
  modifiedAt: Date.parse("2026-09-01T00:00:00Z"),
  content: `v=DMARC1; p=none; rua=${uri}`,
  reportingUri: uri
};
function database(files) {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of files) sqlite.exec(readFileSync(new URL(file, import.meta.url), "utf8"));
  return {
    sqlite,
    async batch(queries) {
      return Promise.all(queries.map((q) => q.run()));
    },
    prepare(sql) {
      let args = [];
      return {
        bind(...values) {
          args = values;
          return this;
        },
        async first() {
          return sqlite.prepare(sql).get(...args) ?? null;
        },
        async all() {
          return { results: sqlite.prepare(sql).all(...args) };
        },
        async run() {
          return { meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } };
        }
      };
    }
  };
}
function fixture() {
  return {
    guard: database(["schema.sql", "history.sql", "automation.sql"]),
    db: database(["delivery.sql", "probes.sql"])
  };
}
let sequence = 0;
async function probe(db, kind, created, { received = true, delivery = "delivered", eventAt = created + 1000 } = {}) {
  const index = ++sequence;
  const id = index.toString(16).padStart(64, "0"),
    nonce = (index + 10000).toString(16).padStart(64, "0");
  db.sqlite.prepare("INSERT INTO guard_sends VALUES(?,?,?,1)").run(id, kind, created);
  db.sqlite
    .prepare("INSERT INTO guard_probes(slot,challenge,kind,created,send_id) VALUES(?,?,?,?,?)")
    .run(index, await fingerprint(nonce), kind, created, id);
  if (delivery)
    db.sqlite
      .prepare("INSERT INTO guard_delivery_events VALUES(?,?,?,?)")
      .run((index + 20000).toString(16).padStart(64, "0"), id, eventAt, delivery);
  if (received) {
    const wire = `Authentication-Results: ${auth}\r\nFrom: ${from}\r\nX-Portfolio-Probe: ${nonce}\r\n\r\nbody`;
    const bytes = new TextEncoder().encode(wire);
    expect(
      await acceptProbe(
        {
          to: mailbox,
          from: "bounce@send.mail.nicolasmgioanni.dev",
          rawSize: bytes.length,
          raw: new Response(bytes).body
        },
        { GUARD_FROM: from, EVIDENCE_DB: db },
        created + 2000
      )
    ).toBe(true);
  }
  return id;
}
async function seedHistory(guard, record, now) {
  const windows = completedUtcWeeks(new Date(now));
  const reports = windows.map(([begin, end], index) => ({
    key: String(index + 1).repeat(64),
    org: "a".repeat(64),
    provider: String(index + 3).repeat(64),
    entry: String(index + 5).repeat(64),
    begin,
    end,
    state: "clean"
  }));
  const data = {
    version: 1,
    record: await hashRecord(record),
    modifiedAt: record.modifiedAt,
    completed: now,
    since: windows[0][0] - 1,
    reports,
    pending: null
  };
  guard.sqlite
    .prepare("INSERT OR REPLACE INTO guard_report_history(singleton,data,lease_until) VALUES(1,?,0)")
    .run(JSON.stringify(data));
}
async function sixPaths(db, now) {
  const weeks = completedUtcWeeks(new Date(now));
  const sent = [];
  for (let w = 0; w < 2; w++) {
    for (let i = 0; i < kinds.length; i++) {
      const at = w === 0 ? weeks[0][0] + (i + 1) * HOUR : weeks[1][1] - (i + 1) * HOUR;
      sent.push(await probe(db, kinds[i], at));
    }
  }
  return sent;
}
const observation = {
  policy: "none",
  reportingUri: "private-address@example.invalid",
  findings: [
    { check: "mail-spf", status: "pass", private: "secret-value" },
    { check: "mail-dkim", status: "pass" }
  ]
};
afterEach(() => vi.useRealTimers());

describe("integrated guard evidence", () => {
  it("requires six independently authenticated delivered paths for each policy stage", async () => {
    for (const [now, record] of [
      [Date.parse("2026-10-05T15:15:00Z"), baseRecord],
      [
        Date.parse("2026-11-02T15:15:00Z"),
        {
          ...baseRecord,
          policy: "quarantine",
          modifiedAt: Date.parse("2026-10-05T15:15:01Z"),
          content: baseRecord.content.replace("p=none", "p=quarantine")
        }
      ]
    ]) {
      const f = fixture();
      await seedHistory(f.guard, record, now);
      await sixPaths(f.db, now);
      expect(await pruneDeliveryEvidence({ db: f.db, now })).toBe(true);
      const evidence = await examine({ ...f, record, now });
      expect(evidence).toMatchObject({
        eligible: true,
        verifiedPaths: 6,
        fresh: true,
        failures: 0,
        history: { status: "review", cleanWeeks: 2 }
      });
      expect(
        f.guard.sqlite
          .prepare("SELECT COUNT(*) AS count FROM guard_receipts WHERE policy=? AND record_modified_at=?")
          .get(record.policy, record.modifiedAt).count
      ).toBe(6);
    }
  });
  it("denies missing, wrong-kind, late, contradicted and stale paths", async () => {
    const now = Date.parse("2026-10-05T15:15:00Z");
    for (const defect of ["missing", "wrong-kind", "late", "contradiction", "stale"]) {
      const f = fixture();
      await seedHistory(f.guard, baseRecord, now);
      const ids = await sixPaths(f.db, now);
      if (defect === "missing") f.db.sqlite.prepare("DELETE FROM guard_delivery_events WHERE send_id=?").run(ids[0]);
      if (defect === "wrong-kind") f.db.sqlite.prepare("UPDATE guard_sends SET kind='receipt' WHERE id=?").run(ids[0]);
      if (defect === "late")
        f.db.sqlite.prepare("UPDATE guard_delivery_events SET event_at=event_at+7200000 WHERE send_id=?").run(ids[0]);
      if (defect === "contradiction")
        f.db.sqlite
          .prepare("INSERT INTO guard_delivery_events VALUES(?,?,?,?)")
          .run("b".repeat(64), ids[0], now - 1000, "bounce");
      if (defect === "stale") f.db.sqlite.prepare("UPDATE guard_probes SET received=NULL WHERE send_id=?").run(ids[3]);
      const evidence = await examine({ ...f, record: baseRecord, now });
      expect(evidence.eligible, defect).toBe(false);
      if (defect === "stale") expect(evidence.fresh).toBe(false);
      else expect(evidence.verifiedPaths).toBeLessThan(6);
    }
  });
  it("does not promote from receipts left behind after a later contradiction", async () => {
    const now = Date.parse("2026-10-05T15:15:00Z"),
      f = fixture();
    await seedHistory(f.guard, baseRecord, now);
    const ids = await sixPaths(f.db, now);
    expect((await examine({ ...f, record: baseRecord, now })).eligible).toBe(true);
    f.db.sqlite
      .prepare("INSERT INTO guard_delivery_events VALUES(?,?,?,?)")
      .run("c".repeat(64), ids[0], now - 1000, "bounce");
    const evidence = await examine({ ...f, record: baseRecord, now });
    expect(evidence.eligible).toBe(false);
    const change = vi.fn();
    const review = async () => (evidence.eligible ? evidence.history : { status: "unavailable", cleanWeeks: 0 });
    expect(await runGuard({ db: f.guard, now, armed: true, record: baseRecord, review, change })).toEqual({
      status: "blocked",
      policy: "none"
    });
    expect(change).not.toHaveBeenCalled();
  });
  it("blocks promotion when an ordinary send has conflicting delivery and DMARC failure events", async () => {
    const now = Date.parse("2026-10-05T15:15:00Z"),
      f = fixture();
    await seedHistory(f.guard, baseRecord, now);
    await sixPaths(f.db, now);
    const id = "e".repeat(64);
    f.db.sqlite.prepare("INSERT INTO guard_sends VALUES(?,?,?,0)").run(id, "receipt", now - HOUR);
    f.db.sqlite
      .prepare("INSERT INTO guard_delivery_events VALUES(?,?,?,?)")
      .run("a".repeat(64), id, now - HOUR + 1000, "delivered");
    f.db.sqlite
      .prepare("INSERT INTO guard_delivery_events VALUES(?,?,?,?)")
      .run("b".repeat(64), id, now - HOUR + 2000, "dmarc");
    expect((await examine({ ...f, record: baseRecord, now })).eligible).toBe(false);
  });
  it("requires spaced, recent probe failures without a contradictory delivery", async () => {
    const now = Date.parse("2026-10-06T12:00:00Z"),
      f = fixture();
    const record = {
      ...baseRecord,
      policy: "quarantine",
      modifiedAt: now - 4 * DAY,
      content: baseRecord.content.replace("p=none", "p=quarantine")
    };
    await seedHistory(f.guard, record, now);
    f.guard.sqlite
      .prepare("INSERT INTO guard_state VALUES(1,?,?,?,?,?,?)")
      .run("quarantine", record.modifiedAt, await hashRecord(record), "none", 1, "ready");
    const first = await probe(f.db, "verification", now - 20 * 60000, { received: false, delivery: "dmarc" });
    await probe(f.db, "receipt", now - 11 * 60000, { received: false, delivery: "dmarc" });
    expect((await examine({ ...f, record, now })).incidentAt).toBeNull();
    await probe(f.db, "owner", now - 9 * 60000, { received: false, delivery: "dmarc" });
    f.db.sqlite
      .prepare("INSERT INTO guard_delivery_events VALUES(?,?,?,?)")
      .run("d".repeat(64), first, now - 1000, "delivered");
    expect((await examine({ ...f, record, now })).incidentAt).toBeNull();
    expect(f.guard.sqlite.prepare("SELECT COUNT(*) AS count FROM guard_incidents").get().count).toBe(0);
  });
  it("creates an incident only after two spaced DMARC failures and rolls the actual guard back once", async () => {
    const now = Date.parse("2026-10-06T12:00:00Z");
    const record = {
      ...baseRecord,
      policy: "quarantine",
      modifiedAt: now - 4 * DAY,
      content: baseRecord.content.replace("p=none", "p=quarantine") + "; sp=none"
    };
    const f = fixture();
    await seedHistory(f.guard, record, now);
    f.guard.sqlite
      .prepare("INSERT INTO guard_state VALUES(1,?,?,?,?,?,?)")
      .run("quarantine", record.modifiedAt, await hashRecord(record), "none", 1, "ready");
    f.guard.sqlite.prepare("INSERT INTO guard_before VALUES(1,?)").run(baseRecord.content);
    const review = vi.fn(async () => ({ status: "unavailable", cleanWeeks: 0 }));
    const change = vi.fn(async (_previous, policy, restore) => ({
      ...baseRecord,
      policy,
      content: restore,
      modifiedAt: now + 1000
    }));
    await probe(f.db, "verification", now - 30 * 60000, {
      received: false,
      delivery: "dmarc",
      eventAt: now - 29 * 60000
    });
    expect((await examine({ ...f, record, now })).incidentAt).toBeNull();
    expect(f.guard.sqlite.prepare("SELECT COUNT(*) AS count FROM guard_incidents").get().count).toBe(0);
    expect(await runGuard({ db: f.guard, now, armed: true, record, review, change })).toEqual({
      status: "idle",
      policy: "quarantine"
    });
    await probe(f.db, "receipt", now - 15 * 60000, { received: false, delivery: "dmarc", eventAt: now - 14 * 60000 });
    expect((await examine({ ...f, record, now })).incidentAt).toBe(now - 14 * 60000);
    expect(f.guard.sqlite.prepare("SELECT COUNT(*) AS count FROM guard_incidents WHERE open=1").get().count).toBe(1);
    expect(await runGuard({ db: f.guard, now, armed: true, record, review, change })).toEqual({
      status: "rolled_back",
      policy: "none"
    });
    expect(change).toHaveBeenCalledTimes(1);
    expect(f.guard.sqlite.prepare("SELECT phase FROM guard_state").get().phase).toBe("locked");
    const restored = { ...baseRecord, modifiedAt: now + 1000 };
    expect(await runGuard({ db: f.guard, now: now + 2000, armed: true, record: restored, review, change })).toEqual({
      status: "locked",
      policy: "none"
    });
    expect(change).toHaveBeenCalledTimes(1);
  });
  it("publishes only coarse status through a private, freshness-limited endpoint", async () => {
    const now = Date.parse("2026-10-05T15:15:00Z"),
      f = fixture();
    await publishStatus({
      guard: f.guard,
      now,
      armed: true,
      observation,
      result: { status: "idle", policy: "none" },
      evidence: { eligible: true, verifiedPaths: 6, failures: 0, history: { cleanWeeks: 2 }, private: "secret-value" },
      rollbackReady: true
    });
    vi.useFakeTimers();
    vi.setSystemTime(now + 1000);
    const response = await status.fetch(new Request("https://guard.internal/v1/status"), { GUARD_DB: f.guard });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const text = await response.text();
    expect(text).not.toContain("private-address");
    expect(text).not.toContain("secret-value");
    expect(JSON.parse(text)).toMatchObject({
      version: 1,
      armed: true,
      policy: "none",
      spf: "pass",
      dkim: "pass",
      cleanWeeks: 2,
      verifiedPaths: 6,
      failures: 0,
      rollbackReady: true,
      state: "ready"
    });
    expect(
      (await status.fetch(new Request("https://guard.internal/v1/status", { method: "POST" }), { GUARD_DB: f.guard }))
        .status
    ).toBe(404);
    expect((await status.fetch(new Request("https://other.invalid/v1/status"), { GUARD_DB: f.guard })).status).toBe(
      404
    );
    vi.setSystemTime(now + 2700001);
    expect((await status.fetch(new Request("https://guard.internal/v1/status"), { GUARD_DB: f.guard })).status).toBe(
      503
    );
  });
});
