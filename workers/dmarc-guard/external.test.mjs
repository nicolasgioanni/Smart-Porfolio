// @vitest-environment node
import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { externalTick } from "./external.mjs";
import { externalSendId } from "./delivery.mjs";
import { mailbox } from "./mailbox.mjs";

const HOUR = 3600000;
const DAY = 24 * HOUR;
const now = Date.parse("2026-10-05T23:30:00Z");
// Valid syntax for an offline fixture only. Every test uses an injected transport.
const recipient = "fixture" + "recipient" + "@gmail.com";

function fixture() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync(new URL("./external.sql", import.meta.url), "utf8"));
  const requests = [];
  let time = now;
  const coverage = { gap: "waiting" };
  const env = {
    EVIDENCE_DB: {
      prepare(query) {
        return {
          bind(...args) {
            return {
              async run() {
                return { meta: { changes: Number(sql.prepare(query).run(...args).changes) } };
              }
            };
          }
        };
      }
    },
    EXTERNAL_ENABLED: "true",
    PROBES_ENABLED: "true",
    EXTERNAL_TO: recipient,
    PROBE_TO: mailbox,
    GUARD_FROM: "contact@mail.nicolasmgioanni.dev",
    PROBE_RESEND_KEY: "re_abcdefghijklmnop",
    REPORT_STATUS: {
      fetch(url, options) {
        expect(url).toBe("https://guard.internal/v1/coverage");
        expect(options.method).toBe("GET");
        expect(options.redirect).toBe("manual");
        expect(options.headers).toEqual({ Accept: "application/json" });
        return Response.json({ version: 1, asOf: time / 1000, collected: time / 1000 - 120, ...coverage });
      }
    }
  };
  function fetcher(url, options) {
    requests.push({ url, options, body: JSON.parse(options.body) });
    return Response.json({ id: "external_" + requests.length });
  }
  function tick(at = now, overrides = {}) {
    time = at;
    return externalTick(env, { fetcher, now: at, ...overrides });
  }
  return { env, requests, tick, coverage, rows: () => sql.prepare("SELECT * FROM external_mail ORDER BY sent_at").all() };
}

describe("controlled external delivery monitoring", () => {
  it("fails closed without explicit enablement, healthy configuration and a single fixed Gmail destination", async () => {
    for (const [key, value] of [
      ["EXTERNAL_ENABLED", undefined],
      ["EXTERNAL_ENABLED", "false"],
      ["PROBES_ENABLED", "false"],
      ["EXTERNAL_TO", undefined],
      ["EXTERNAL_TO", "short@gmail.com"],
      ["EXTERNAL_TO", "person@example.org"],
      ["EXTERNAL_TO", "two..dots@gmail.com"],
      ["EXTERNAL_TO", recipient + ".elsewhere"],
      ["EXTERNAL_TO", recipient + "\r\nother@example.org"],
      ["EXTERNAL_TO", recipient + ", " + recipient],
      ["EXTERNAL_TO", [recipient]],
      ["GUARD_FROM", "elsewhere@example.org"],
      ["PROBE_TO", recipient],
      ["PROBE_RESEND_KEY", "invalid"]
    ]) {
      const f = fixture();
      f.env[key] = value;
      expect(["off", "blocked"]).toContain(await f.tick());
      expect(f.rows()).toEqual([]);
      expect(f.requests).toEqual([]);
    }
  });

  it("claims once across concurrent ticks, respects minimum age at UTC rollover and defers to path checks", async () => {
    const f = fixture();
    expect(await f.tick(now, { busy: true })).toBe("idle");
    expect(f.requests).toHaveLength(0);
    await Promise.all([f.tick(), f.tick(), f.tick()]);
    expect(f.requests).toHaveLength(1);
    const { url, options, body } = f.requests[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(options.redirect).toBe("manual");
    expect(options.method).toBe("POST");
    expect(options.headers["Idempotency-Key"]).toBe("portfolio-dmarc/probe/" + Math.floor(now / DAY));
    expect(body.to).toEqual([recipient]);
    expect(body.subject).toContain("Daily email authentication check");
    expect(Object.keys(body).sort()).toEqual(["from", "subject", "text", "to"]);
    expect(body.text).not.toMatch(/https?:|passkey|code/i);
    expect(f.rows()[0].send_id).toBe(await externalSendId("external_1", recipient));
    expect(JSON.stringify(f.rows())).not.toContain(recipient);
    expect(JSON.stringify(f.rows())).not.toContain("external_1");
    expect(await f.tick(now + 19 * HOUR)).toBe("idle");
    expect(await f.tick(now + 20 * HOUR)).toBe("probe");
    expect(await f.tick(now + 24 * HOUR)).toBe("idle");
    expect(f.requests).toHaveLength(2);
  });

  it("does not dispatch an alert on a delayed, stale, future, missing or malformed observation", async () => {
    const f = fixture();
    await f.tick();
    const t = now + HOUR;
    for (const overrides of [
      { gap: "waiting" },
      { gap: "no_traffic" },
      { gap: "unavailable" },
      { gap: "covered" },
      { version: 2 },
      { collected: null },
      { collected: t / 1000 + 1 },
      { collected: t / 1000 - 86401 },
      { asOf: t / 1000 - 2701 },
      { asOf: t / 1000 + 1 }
    ]) {
      for (const key of Object.keys(f.coverage)) delete f.coverage[key];
      Object.assign(f.coverage, { gap: "overdue" }, overrides);
      expect(await f.tick(t)).toBe("idle");
    }
    f.env.REPORT_STATUS.fetch = () => new Response(null, { status: 503 });
    await expect(f.tick(t)).rejects.toThrow();
    expect(f.requests).toHaveLength(1);
  });

  it("only alerts for overdue reports and suppresses repeat alerts for 72 hours", async () => {
    const f = fixture();
    f.coverage.gap = "overdue";
    f.coverage.url = "https://untrusted.example";
    f.coverage.to = "someone@example.test";
    expect(await f.tick()).toBe("probe");
    expect(await f.tick(now + HOUR)).toBe("alert");
    const alert = f.requests[1];
    expect(alert.body.to).toEqual([recipient]);
    expect(alert.body.text).toContain("48 hours");
    expect(alert.options.body).not.toMatch(/untrusted|someone/);
    expect(await f.tick(now + HOUR * 2)).toBe("idle");
    expect(await f.tick(now + HOUR * 72)).toBe("probe");
    expect(await f.tick(now + HOUR * 72.5)).toBe("idle");
    expect(await f.tick(now + HOUR * 73)).toBe("alert");
    expect(f.rows().map((row) => row.kind)).toEqual(["probe", "alert", "probe", "alert"]);
  });

  it("does not retry uncertain sends and expires attempts even when sending is disabled", async () => {
    const f = fixture();
    const fetcher = () => new Response("{}", { status: 302, headers: { location: "https://other.invalid" } });
    await expect(f.tick(now, { fetcher })).rejects.toThrow("dispatch unconfirmed");
    expect(f.rows()).toMatchObject([{ failed_at: now, send_id: null }]);
    expect(await f.tick(now + HOUR)).toBe("idle");
    f.env.EXTERNAL_ENABLED = "false";
    expect(await f.tick(now + DAY * 25)).toBe("off");
    expect(f.rows()).toEqual([]);
    expect(f.requests).toEqual([]);
  });
});
