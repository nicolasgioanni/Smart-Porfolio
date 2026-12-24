// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { sampleSenderAuth } from "./sensor.mjs";

const now = Date.parse("2026-10-05T15:15:00Z");
const record = {
  policy: "quarantine",
  modifiedAt: now - 86400000,
  content: "v=DMARC1; p=quarantine; sp=none; rua=mailto:re+fixture@dmarc.postmarkapp.com",
  reportingUri: "mailto:re+fixture@dmarc.postmarkapp.com"
};
const hash = async (value) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(JSON.stringify([value.content, value.reportingUri]))
      )
    ),
    (b) => b.toString(16).padStart(2, "0")
  ).join("");
async function database(owned = 1, stateRecord = record) {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
  sql.exec(readFileSync(new URL("./sensor.sql", import.meta.url), "utf8"));
  sql
    .prepare("INSERT INTO guard_state VALUES(1,?,?,?, 'none',?,'ready')")
    .run(stateRecord.policy, stateRecord.modifiedAt, await hash(stateRecord), owned);
  const db = {
    prepare(query) {
      return {
        async run() {
          return { meta: { changes: Number(sql.prepare(query).run().changes) } };
        },
        bind(...params) {
          return {
            async run() {
              return { meta: { changes: Number(sql.prepare(query).run(...params).changes) } };
            },
            async first() {
              return sql.prepare(query).get(...params) ?? null;
            }
          };
        }
      };
    }
  };
  return { db, sql };
}
function dns(mode = "absent", mutate = () => {}) {
  return vi.fn(async (url, options) => {
    expect(options.redirect).toBe("manual");
    const parsed = new URL(url),
      name = parsed.searchParams.get("name");
    expect(["cloudflare-dns.com", "dns.google"]).toContain(parsed.hostname);
    expect(parsed.searchParams.get("type")).toBe("16");
    const missing = typeof mode === "function" ? mode(name, parsed.hostname) : mode === "absent";
    const result = {
      Status: missing ? 3 : 0,
      Question: [{ name: `${name}.`, type: 16 }],
      ...(missing
        ? { Authority: [{ name: "nicolasmgioanni.dev.", type: 6, data: "ns.example. host.example. 1 2 3 4 5" }] }
        : {
            Answer: [
              {
                name: `${name}.`,
                type: 16,
                data: name.startsWith("resend.") ? "v=DKIM1; p=ZmFrZQ==" : "v=spf1 include:amazonses.com ~all"
              }
            ]
          })
    };
    mutate(result, parsed);
    return Response.json(result, { headers: { "content-type": "application/dns-json" } });
  });
}
const sample = (db, time, fetcher, r = record) => sampleSenderAuth({ db, now: time, record: r, fetcher });

describe("sender authentication sensor", () => {
  it("returns healthy only for both independently matching expected TXT records", async () => {
    const { db } = await database();
    const fetcher = dns("present");
    expect(await sample(db, now, fetcher)).toBe("healthy");
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
  it("records one incident only after two distinct two-resolver double-absence samples", async () => {
    const { db, sql } = await database();
    const fetcher = dns();
    expect(await sample(db, now, fetcher)).toBe("suspect");
    expect(await sample(db, now + 9 * 60000, fetcher)).toBe("suspect");
    expect(await sample(db, now + 10 * 60000, fetcher)).toBe("incident");
    expect(await sample(db, now + 11 * 60000, fetcher)).toBe("incident");
    expect(sql.prepare("SELECT count(*) AS count FROM guard_incidents").get().count).toBe(1);
    expect(sql.prepare("SELECT confirmation FROM guard_incidents").get().confirmation).toBe(
      "confirmed_sender_auth_loss"
    );
  });
  it("requires both absent, resets samples when one recovers, and rejects stale samples", async () => {
    const { db, sql } = await database();
    expect(await sample(db, now, dns())).toBe("suspect");
    expect(
      await sample(
        db,
        now + 600000,
        dns((name) => name.startsWith("resend."))
      )
    ).toBe("suspect");
    expect(sql.prepare("SELECT count(*) AS count FROM guard_sender_samples").get().count).toBe(0);
    expect(await sample(db, now + 1200000, dns())).toBe("suspect");
    expect(await sample(db, now + 3700000, dns())).toBe("suspect");
    expect(sql.prepare("SELECT count(*) AS count FROM guard_incidents").get().count).toBe(0);
  });
  it("accepts exactly the forty-minute boundary but not repeated timestamps", async () => {
    const { db } = await database();
    expect(await sample(db, now, dns())).toBe("suspect");
    expect(await sample(db, now, dns())).toBe("unknown");
    expect(await sample(db, now + 2400000, dns())).toBe("incident");
  });
  it("clears an earlier sample when input becomes invalid", async () => {
    const { db, sql } = await database();
    expect(await sample(db, now, dns())).toBe("suspect");
    expect(await sample(db, now + 600000, dns(), { ...record, modifiedAt: -1 })).toBe("unknown");
    expect(sql.prepare("SELECT count(*) AS count FROM guard_sender_samples").get().count).toBe(0);
  });
  it("requires an owned ready stage matching exact policy, timestamp and digest", async () => {
    for (const change of ["unowned", "locked", "policy", "time", "digest"]) {
      const f = await database(change === "unowned" ? 0 : 1);
      if (change === "locked") f.sql.exec("UPDATE guard_state SET phase='locked'");
      if (change === "policy") f.sql.exec("UPDATE guard_state SET policy='reject'");
      if (change === "time") f.sql.exec("UPDATE guard_state SET modified_at=modified_at-1");
      if (change === "digest") f.sql.exec("UPDATE guard_state SET record_digest='wrong'");
      expect(await sample(f.db, now, dns())).toBe("unknown");
      expect(await sample(f.db, now + 600000, dns())).toBe("unknown");
      expect(f.sql.prepare("SELECT count(*) AS count FROM guard_incidents").get().count).toBe(0);
    }
  });
  it("never creates an incident at none, but still reports missing authentication", async () => {
    const r = { ...record, policy: "none" };
    const f = await database(0, r);
    expect(await sample(f.db, now, dns(), r)).toBe("suspect");
    expect(await sample(f.db, now + 600000, dns(), r)).toBe("suspect");
    expect(f.sql.prepare("SELECT count(*) AS count FROM guard_incidents").get().count).toBe(0);
  });
  it("rejects transient errors, disagreement, CNAME, malformed or missing SOA and questions", async () => {
    const cases = [
      dns((_, host) => host === "dns.google"),
      dns("absent", (result, url) => {
        if (url.hostname === "dns.google") result.Status = 0;
      }),
      dns("absent", (result) => {
        delete result.Authority;
      }),
      dns("absent", (result) => {
        result.Authority[0].name = "unrelated.example";
      }),
      dns("absent", (result) => {
        result.Answer = [{ name: result.Question[0].name, type: 5, data: "elsewhere.example" }];
      }),
      dns("absent", (result) => {
        result.Question[0].name = "other.example";
      }),
      dns("absent", (result) => {
        result.TC = true;
      }),
      async () => {
        throw Error("private");
      },
      async () => new Response(null, { status: 302, headers: { location: "https://example.org" } })
    ];
    for (const fetcher of cases) {
      const f = await database();
      expect(await sample(f.db, now, dns())).toBe("suspect");
      expect(await sample(f.db, now + 600000, fetcher)).toBe("unknown");
      expect(f.sql.prepare("SELECT count(*) AS count FROM guard_sender_samples").get().count).toBe(0);
      expect(f.sql.prepare("SELECT count(*) AS count FROM guard_incidents").get().count).toBe(0);
    }
  });
  it("admits matching NODATA and rejects oversized or slow responses", async () => {
    const f = await database();
    const nodata = dns("absent", (result) => {
      result.Status = 0;
    });
    expect(await sample(f.db, now, nodata)).toBe("suspect");
    expect(await sample(f.db, now + 600000, nodata)).toBe("incident");
    const g = await database();
    expect(
      await sample(
        g.db,
        now,
        async () => new Response("x", { headers: { "content-type": "application/json", "content-length": "65537" } })
      )
    ).toBe("unknown");
    vi.useFakeTimers();
    try {
      let started;
      const running = new Promise((resolve) => {
        started = resolve;
      });
      const pending = sample(g.db, now + 600000, () => {
        started();
        return new Promise(() => {});
      });
      await running;
      await vi.advanceTimersByTimeAsync(5001);
      expect(await pending).toBe("unknown");
    } finally {
      vi.useRealTimers();
    }
  });
});
