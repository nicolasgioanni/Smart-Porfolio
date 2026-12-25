// @vitest-environment node
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import worker, { sendProbe } from "./probes.mjs";
import { acceptProbe, fingerprint, mailbox } from "./mailbox.mjs";

const now = Date.parse("2026-10-12T00:00:00Z");
const from = "contact@mail.nicolasmgioanni.dev";
const auth =
  "mx.cloudflare.net; dkim=pass header.d=mail.nicolasmgioanni.dev header.s=resend;\r\n\tspf=pass (authenticated) smtp.mailfrom=bounce@send.mail.nicolasmgioanni.dev; dmarc=pass (p=none) header.from=mail.nicolasmgioanni.dev";
function database() {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of ["delivery.sql", "probes.sql"]) sqlite.exec(readFileSync(new URL(name, import.meta.url), "utf8"));
  const db = {
    sqlite,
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
        async run() {
          const r = sqlite.prepare(sql).run(...args);
          return { meta: { changes: Number(r.changes) } };
        }
      };
    },
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const result = [];
        for (const statement of statements) result.push(await statement.run());
        sqlite.exec("COMMIT");
        return result;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    }
  };
  return db;
}
function fixture() {
  const db = database(),
    requests = [];
  const env = {
    EVIDENCE_DB: db,
    PROBES_ENABLED: "true",
    GUARD_FROM: from,
    PROBE_TO: mailbox,
    PROBE_RESEND_KEY: "re_abcdefghijklmnop"
  };
  const fetcher = async (url, options) => {
    requests.push({ url, options, body: JSON.parse(options.body) });
    return new Response(JSON.stringify({ id: `send_${requests.length}` }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };
  return { db, env, requests, fetcher };
}
function message(
  nonce,
  {
    authValue = auth,
    before = "",
    after = "",
    to = mailbox,
    envelopeFrom = "bounce@send.mail.nicolasmgioanni.dev",
    headerFrom = from
  } = {}
) {
  const wire = `${before}Authentication-Results: ${authValue}\r\n${after}From: ${headerFrom}\r\nX-Portfolio-Probe: ${nonce}\r\n\r\nbody`;
  const bytes = new TextEncoder().encode(wire);
  return { to, from: envelopeFrom, rawSize: bytes.length, raw: new Response(bytes).body };
}
async function send(f, time = now) {
  return sendProbe(f.env, { now: time, fetcher: f.fetcher });
}

describe("private controlled delivery probes", () => {
  it("sends only to the fixed mailbox and accepts Cloudflare's first authentication header once", async () => {
    const f = fixture();
    expect(await send(f)).toBe("sent");
    const { url, options, body } = f.requests[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(options.redirect).toBe("manual");
    expect(options.method).toBe("POST");
    expect(body.to).toEqual([mailbox]);
    expect(body.from).toBe(`Nicolas Gioanni <${from}>`);
    expect(body.reply_to).toBe(mailbox);
    const nonce = body.headers["X-Portfolio-Probe"];
    expect(nonce).toMatch(/^[0-9a-f]{64}$/);
    const stored = f.db.sqlite.prepare("SELECT * FROM guard_probes").get();
    expect(stored.challenge).toBe(await fingerprint(nonce));
    expect(JSON.stringify(stored)).not.toContain(nonce);
    expect(JSON.stringify(stored)).not.toContain(mailbox);
    const laterForged = "Authentication-Results: attacker.example; dkim=fail\r\n";
    expect(
      await acceptProbe(
        message(nonce, { after: laterForged, headerFrom: `"Nicolas Gioanni" <${from}>` }),
        f.env,
        now + 1000
      )
    ).toBe(true);
    expect(await acceptProbe(message(nonce), f.env, now + 2000)).toBe(false);
  });
  it("rejects forged first headers and independently requires aligned DKIM, SPF and DMARC", async () => {
    const f = fixture();
    await send(f);
    const nonce = f.requests[0].body.headers["X-Portfolio-Probe"];
    const variants = [
      { before: "Authentication-Results: attacker.example; dkim=pass\r\n" },
      { authValue: auth.replace("dkim=pass", "dkim=fail") },
      { authValue: auth.replace("header.s=resend", "header.s=other") },
      { authValue: auth.replace("header.d=mail.nicolasmgioanni.dev", "header.d=other.example") },
      { authValue: auth.replace("spf=pass", "spf=fail") },
      { authValue: auth.replace("dmarc=pass", "dmarc=fail") },
      { authValue: auth.replace("header.from=mail.nicolasmgioanni.dev", "header.from=other.example") },
      { authValue: auth.replace("mx.cloudflare.net;", "other.example;") },
      { authValue: auth.replace("header.s=resend", "header.s=resend header.s=other") },
      { authValue: auth.replace("mx.cloudflare.net;", "mx.cloudflare.net, attacker.example;") },
      { authValue: auth.replace("dkim=pass", 'dkim="pass"') },
      { to: "elsewhere@example.net" },
      { envelopeFrom: "bounce@other.example" },
      { headerFrom: "different@mail.nicolasmgioanni.dev" },
      { headerFrom: `Other <${from}>` },
      { headerFrom: `Nicolas Gioanni <${from}>, outsider@example.org` },
      { after: `X-Portfolio-Probe: ${nonce}\r\n` }
    ];
    for (const change of variants)
      expect(await acceptProbe(message(nonce, change), f.env, now + 1000), JSON.stringify(change)).toBe(false);
    expect(await acceptProbe(message(nonce), f.env, now + 3600001)).toBe(false);
    expect(await acceptProbe(message(nonce), f.env, now + 1000)).toBe(true);
  });
  it("rejects a malformed combined authentication field with contradictory results", async () => {
    const f = fixture();
    await send(f);
    const nonce = f.requests[0].body.headers["X-Portfolio-Probe"];
    const combined = auth + "; attacker.example; dmarc=fail header.from=mail.nicolasmgioanni.dev";
    expect(await acceptProbe(message(nonce, { authValue: combined }), f.env, now + 1000)).toBe(false);
  });
  it("blocks invalid configuration before outbound calls, and caps regular sends at three daily", async () => {
    const f = fixture();
    expect(await sendProbe({ ...f.env, PROBE_TO: "elsewhere@example.net" }, { now, fetcher: f.fetcher })).toBe(
      "blocked"
    );
    expect(await sendProbe({ ...f.env, GUARD_FROM: "victim@example.net" }, { now, fetcher: f.fetcher })).toBe(
      "blocked"
    );
    expect(await sendProbe({ ...f.env, PROBES_ENABLED: "false" }, { now, fetcher: f.fetcher })).toBe("off");
    expect(f.requests).toHaveLength(0);
    for (const hours of [0, 8, 16]) expect(await send(f, now + hours * 3600000)).toBe("sent");
    expect(await send(f, now + 17 * 3600000)).toBe("idle");
    expect(f.requests).toHaveLength(3);
    expect(f.requests.map((v) => v.body.subject)).toEqual(
      expect.arrayContaining([expect.stringContaining("DMARC probe")])
    );
  });
  it("permits two spaced consecutive confirmations only following DMARC failure", async () => {
    const f = fixture();
    await send(f);
    const sent = f.db.sqlite.prepare("SELECT id FROM guard_sends").get().id;
    f.db.sqlite
      .prepare("INSERT INTO guard_delivery_events(event_id,send_id,event_at,outcome) VALUES(?,?,?,?)")
      .run("a".repeat(64), sent, now + 60000, "dmarc");
    expect(await send(f, now + 9 * 60000)).toBe("idle");
    expect(await send(f, now + 10 * 60000)).toBe("sent");
    expect(await send(f, now + 20 * 60000)).toBe("sent");
    expect(await send(f, now + 30 * 60000)).toBe("idle");
    expect(await send(f, now + 8 * 3600000)).toBe("sent");
    expect(await send(f, now + 16 * 3600000)).toBe("sent");
    expect(await send(f, now + 17 * 3600000)).toBe("idle");
    expect(f.requests).toHaveLength(5);
    expect(f.db.sqlite.prepare("SELECT COUNT(*) AS count FROM guard_probes").get().count).toBe(5);
  });
  it("keeps the existing probes first and sends to the owner only on a separate idle tick", async () => {
    const f = fixture();
    f.db.sqlite.exec(readFileSync(new URL("./external.sql", import.meta.url), "utf8"));
    f.env.EXTERNAL_ENABLED = "true";
    f.env.EXTERNAL_TO = "synthetic" + "@gmail.com";
    f.env.REPORT_STATUS = { fetch: async () => Response.json({ gap: "waiting" }) };
    const logs = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.stubGlobal("fetch", f.fetcher);
    try {
      for (const minutes of [0, 15, 30, 480]) {
        vi.setSystemTime(now + minutes * 60000);
        await worker.scheduled({}, f.env);
      }
      expect(f.requests.map(({ body }) => body.to)).toEqual([[mailbox], [f.env.EXTERNAL_TO], [mailbox]]);
      expect(f.db.sqlite.prepare("SELECT COUNT(*) AS n FROM guard_sends").get().n).toBe(2);
      expect(f.db.sqlite.prepare("SELECT COUNT(*) AS n FROM external_mail").get().n).toBe(1);
      expect(JSON.stringify(logs.mock.calls)).not.toContain(f.env.EXTERNAL_TO);
    } finally {
      logs.mockRestore();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
  it("does not retry an uncertain send or follow provider redirects", async () => {
    const f = fixture();
    const redirect = async (_url, options) => {
      expect(options.redirect).toBe("manual");
      return new Response("{}", {
        status: 302,
        headers: { "content-type": "application/json", location: "https://other.example/" }
      });
    };
    await expect(sendProbe(f.env, { now, fetcher: redirect })).rejects.toThrow();
    expect(await send(f, now + 11 * 60000)).toBe("idle");
    expect(f.requests).toHaveLength(0);
  });
});
