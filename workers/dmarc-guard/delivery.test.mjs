// @vitest-environment node
import { describe, expect, it, vi, afterEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createHash, createHmac } from "node:crypto";
import worker, { deliveredProbe, deliveryEvidence, pruneDeliveryEvidence, externalSendId } from "./delivery.mjs";

const now = Date.parse("2026-10-05T15:00:00Z"),
  from = "contact@mail.nicolasmgioanni.dev";
const secretBytes = Buffer.from("test-secret-0123456789-0123456789"),
  secret = `whsec_${secretBytes.toString("base64")}`;
const hash = (s) => createHash("sha256").update(s).digest("hex");
const record = { policy: "quarantine", modifiedAt: now - 2 * 3600000 };
afterEach(() => vi.useRealTimers());
function fixture() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync(new URL("./delivery.sql", import.meta.url), "utf8"));
  sql.exec(readFileSync(new URL("./external.sql", import.meta.url), "utf8"));
  const db = {
    prepare(query) {
      return {
        bind(...args) {
          return {
            async run() {
              return { meta: { changes: Number(sql.prepare(query).run(...args).changes) } };
            },
            async first() {
              return sql.prepare(query).get(...args) ?? null;
            }
          };
        }
      };
    },
    async batch(statements) {
      for (const statement of statements) await statement.run();
    }
  };
  return { sql, db, env: { EVIDENCE_DB: db, RESEND_WEBHOOK_SECRET: secret, GUARD_FROM: from } };
}
function event(type, id, overrides = {}) {
  return {
    type,
    created_at: new Date(now - 1000).toISOString(),
    data: {
      from,
      to: ["private@example.com"],
      email_id: id,
      created_at: new Date(now - 2000).toISOString(),
      subject: "Your contact verification code",
      ...overrides
    }
  };
}
async function post(env, payload, eventId = "msg_1", options = {}) {
  const body = typeof payload === "string" ? payload : JSON.stringify(payload),
    timestamp = String(options.timestamp ?? Math.floor(now / 1000));
  const signature = createHmac("sha256", secretBytes).update(`${eventId}.${timestamp}.${body}`).digest("base64");
  const request = new Request("https://example.test/resend", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "svix-id": eventId,
      "svix-timestamp": timestamp,
      "svix-signature": options.signature ?? `v1,${signature}`
    },
    body
  });
  return (await worker.fetch(request, env)).status;
}
describe("signed private delivery evidence", () => {
  it("authenticates raw bytes, freshness, size and sender and never persists personal fields", async () => {
    vi.setSystemTime(now);
    const { env, sql } = fixture(),
      payload = event("email.sent", "abc", { from: `Nicolas Gioanni <${from}>` });
    expect(await post(env, payload, "invalid", { signature: `v1,${Buffer.alloc(32).toString("base64")}` })).toBe(401);
    expect(await post(env, payload, "old", { timestamp: Math.floor(now / 1000) - 301 })).toBe(401);
    expect(await post(env, event("email.sent", "wrong", { from: "other@mail.nicolasmgioanni.dev" }), "wrong")).toBe(
      200
    );
    expect(await post(env, "x".repeat(32769), "large")).toBe(503);
    expect(await post(env, payload)).toBe(200);
    expect(sql.prepare("SELECT * FROM guard_sends").all()).toEqual([
      { id: hash("abc"), kind: "verification", sent_at: now - 2000, probe: 0 }
    ]);
    expect(JSON.stringify(sql.prepare("SELECT * FROM guard_sends").all())).not.toContain("private@example.com");
  });
  it("registers only expected contact subjects, and retries outcomes that arrive before their send", async () => {
    vi.setSystemTime(now);
    const { env, sql } = fixture();
    expect(await post(env, event("email.delivered", "late"), "early")).toBe(503);
    expect(await post(env, event("email.sent", "late"), "sent")).toBe(200);
    expect(await post(env, event("email.delivered", "late"), "early")).toBe(200);
    expect(await post(env, event("email.delivered", "late"), "early")).toBe(200);
    expect(sql.prepare("SELECT count(*) n FROM guard_delivery_events").get().n).toBe(1);
    expect(
      await post(
        env,
        event("email.sent", "probe", { subject: "[DMARC probe] Your contact verification code" }),
        "probe"
      )
    ).toBe(200);
    expect(await post(env, event("email.sent", "other", { to: ["a", "b"] }), "multiple")).toBe(400);
  });
  it("requires a delivered controlled probe without a contradictory bounce", async () => {
    vi.setSystemTime(now);
    const { env, sql, db } = fixture(),
      id = hash("probe");
    sql.prepare("INSERT INTO guard_sends VALUES (?,?,?,1)").run(id, "receipt", now - 10000);
    expect(
      await post(env, event("email.delivered", "probe", { to: ["dmarc-probe@check.nicolasmgioanni.dev"] }), "delivered")
    ).toBe(200);
    expect(await deliveredProbe({ db, id })).toBe(true);
    expect(await deliveredProbe({ db, id: "probe" })).toBe(false);
    expect(
      await post(
        env,
        event("email.bounced", "probe", {
          to: ["dmarc-probe@check.nicolasmgioanni.dev"],
          bounce: { type: "Permanent", message: "mailbox does not exist" }
        }),
        "bounced"
      )
    ).toBe(200);
    expect(await deliveredProbe({ db, id })).toBe(false);
  });
  it("counts distinct explicit DMARC failures and requires two time-separated controlled probes", async () => {
    vi.setSystemTime(now);
    const { env, sql, db } = fixture();
    const bounce = { bounce: { type: "Permanent", message: "550 5.7.26 DMARC policy rejected" } };
    for (const [id, age, probe] of [
      ["p1", 30, 1],
      ["p2", 15, 1],
      ["real", 12, 0],
      ["ordinary", 11, 0]
    ]) {
      sql.prepare("INSERT INTO guard_sends VALUES (?,?,?,?)").run(hash(id), "verification", now - age * 60000, probe);
      expect(
        await post(
          env,
          event(
            "email.bounced",
            id,
            id === "ordinary"
              ? { bounce: { type: "Permanent", message: "mailbox not found" } }
              : { ...bounce, ...(probe ? { to: ["dmarc-probe@check.nicolasmgioanni.dev"] } : {}) }
          ),
          id
        )
      ).toBe(200);
    }
    expect(await deliveryEvidence({ db, now, record })).toEqual({ failures: 3, incidentAt: now - 1000 });
    expect(await deliveryEvidence({ db, now, record: { ...record, policy: "none" } })).toEqual({
      failures: 3,
      incidentAt: null
    });
    expect(await deliveryEvidence({ db, now, record: { ...record, modifiedAt: now - 13 * 60000 } })).toEqual({
      failures: 1,
      incidentAt: null
    });
    expect(
      await post(env, event("email.delivered", "p1", { to: ["dmarc-probe@check.nicolasmgioanni.dev"] }), "conflict")
    ).toBe(200);
    expect(await deliveryEvidence({ db, now, record })).toEqual({ failures: 3, incidentAt: null });
  });
  it("enforces the route, fails closed on database errors, and expires old evidence independently", async () => {
    vi.setSystemTime(now);
    const { db, sql, env } = fixture();
    expect((await worker.fetch(new Request("https://example.test/elsewhere", { method: "POST" }), env)).status).toBe(
      404
    );
    expect((await worker.fetch(new Request("https://example.test/resend"), env)).status).toBe(405);
    expect(
      await deliveryEvidence({
        db: {
          prepare() {
            throw new Error("private");
          }
        },
        now,
        record
      })
    ).toEqual({ failures: null, incidentAt: null });
    sql.prepare("INSERT INTO guard_sends VALUES (?,?,?,1)").run(hash("old"), "owner", now - 25 * 86400000);
    expect(await pruneDeliveryEvidence({ db, now })).toBe(true);
    expect(sql.prepare("SELECT COUNT(*) n FROM guard_sends").get().n).toBe(0);
  });
  it("checks a fixed Svix signature against the exact wire bytes before parsing", async () => {
    const timestamp = 1731705121;
    vi.setSystemTime(timestamp * 1000);
    const { env } = fixture();
    // Known answer generated independently using Python hmac.digest and the synthetic fixture key.
    const signature = "v1,ivt1k9Z7VzgNcZRuAE6gLJOGye46SmNnyND2BgxwQlA=";
    const body = '{"event_type":"ping","data":{"success":true}}';
    // The signature passes, then the unrelated event schema is rejected.
    expect(await post(env, body, "msg_fixture", { timestamp, signature })).toBe(400);
    expect(await post(env, body + " ", "msg_fixture", { timestamp, signature })).toBe(401);
  });
  it("ignores mismatched destinations for an already registered probe", async () => {
    vi.setSystemTime(now);
    const { env, sql, db } = fixture();
    const id = hash("probe");
    sql.prepare("INSERT INTO guard_sends VALUES (?,?,?,1)").run(id, "verification", now - 10000);
    expect(await post(env, event("email.delivered", "probe"), "wrong-dest")).toBe(200);
    expect(await deliveredProbe({ db, id })).toBe(false);
  });
  it("binds external outcomes to signed id and recipient, isolated from promotion and rollback", async () => {
    vi.setSystemTime(now);
    const { env, sql, db } = fixture();
    const id = "external-test-1";
    const to = "test@example.com";
    const outcome = event("email.delivered", id, { to: [to] });
    const signedId = await externalSendId(id, to);
    const row = () => sql.prepare("SELECT * FROM external_mail").get();
    const sent = event("email.sent", id, { to: [to], subject: "[Portfolio] Daily email authentication check" });
    expect(await post(env, sent)).toBe(200);
    expect(await post(env, outcome, "early")).toBe(503);
    sql.prepare("INSERT INTO external_mail(kind,day,sent_at,send_id) VALUES ('probe',?,?,?)")
      .run(Math.floor(now / 86400000), now - 10000, signedId);
    expect(await post(env, outcome, "unsigned", { signature: "v1,none" })).toBe(401);
    expect(await post(env, event("email.delivered", id), "other_destination")).toBe(503);
    expect(await post(env, event("email.delivered", "other", { to: [to] }), "other_provider_id")).toBe(503);
    expect(row().delivered_at).toBeNull();
    expect(await post(env, outcome, "early")).toBe(200);
    expect(await post(env, outcome, "early")).toBe(200);
    expect(row().delivered_at).toBe(now - 1000);
    expect(row().failed_at).toBeNull();
    const bounced = event("email.bounced", id, {
      to: [to],
      bounce: { type: "Permanent", message: "550 5.7.26 DMARC policy rejected" }
    });
    expect(await post(env, bounced, "bounce")).toBe(200);
    expect(row().failed_at).toBe(now - 1000);
    expect(JSON.stringify(row())).not.toContain(to);
    expect(JSON.stringify(row())).not.toContain(id);
    expect(await deliveredProbe({ db, id: signedId })).toBe(false);
    expect(sql.prepare("SELECT * FROM guard_sends").all()).toEqual([]);
    expect(sql.prepare("SELECT * FROM guard_delivery_events").all()).toEqual([]);
    expect(await deliveryEvidence({ db, now, record })).toEqual({ failures: 0, incidentAt: null });
  });
});
