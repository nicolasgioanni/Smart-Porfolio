// @vitest-environment node
import { readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import JSZip from "jszip";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import worker, { reportAddress } from "./inbox.mjs";

const now = Date.parse("2026-12-25T01:00:00Z");
const day = 86400000;
const domain = "nicolasmgioanni.dev";
let runtime, db;
beforeAll(async () => {
  // Only this offline workerd harness exposes a fetch handler.
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      sourcefile: "inbox-runtime-fixture.mjs",
      contents: `
      import {acceptAggregate} from "./workers/dmarc-guard/inbox.mjs";
      globalThis.fetch=async()=>{throw Error("network forbidden");};
      export default {async fetch(request,env){
        const {to,wire,now}=await request.json();
        const bytes=new TextEncoder().encode(wire);
        return Response.json(await acceptAggregate({to,raw:new Response(bytes).body,rawSize:bytes.length},env,now));
      }};`
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: "es2022"
  });
  runtime = new Miniflare(convertV4MiniflareOptions({
    cf: false, port: 0, host: "127.0.0.1",
    workers: [{
      name: "inbox-offline", modules: true, compatibilityDate: "2026-10-01",
      script: bundle.outputFiles[0].text, d1Databases: ["INBOX_DB"]
    }]
  }));
  await runtime.ready;
  db = await runtime.getD1Database("INBOX_DB");
  await applySchema();
}, 20000);

async function applySchema() {
  const schema = await readFile(new URL("./inbox.sql", import.meta.url), "utf8");
  for (const statement of schema.replace(/^--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean))
    await db.prepare(statement).run();
}
beforeEach(async () => { await db.prepare("DELETE FROM inbox_reports").run(); });
afterAll(async () => { await runtime?.dispose(); });

function xml(site = domain, at = now) {
  const end = Math.floor(at / 1000) - 3601;
  const row = (n, dkim, spf) => `<record><row><source_ip>192.0.2.13</source_ip>
    <count>${n}</count><policy_evaluated><disposition>none</disposition>
    <dkim>${dkim}</dkim><spf>${spf}</spf></policy_evaluated></row>
    <identifiers><header_from>${site}</header_from></identifiers></record>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
    <feedback><report_metadata><org_name>Example</org_name><email>reports@example.org</email>
    <report_id>synthetic-id-${end}</report_id><date_range><begin>${end - 86399}</begin><end>${end}</end>
    </date_range></report_metadata><policy_published><domain>${site}</domain><p>reject</p></policy_published>
    ${row(3,"pass","fail")}${row(2,"fail","pass")}${row(1,"fail","fail")}</feedback>`;
}
const auth = "Authentication-Results: mx.cloudflare.net;\r\n\tspf=pass smtp.mailfrom=example.org; dmarc=pass (p=reject) header.from=example.org";
const from = "From: Example Reports <reports@example.org>";
const direct = (body) => [auth, from, "Content-Type: application/xml", "", body].join("\r\n");
function attached(bytes, type = "application/gzip") {
  return [auth, from, 'Content-Type: multipart/mixed; boundary="part"', "", "--part",
    "Content-Type: text/plain", "", "Summary", "--part", "Content-Type: " + type,
    "Content-Transfer-Encoding: base64", "", bytes.toString("base64"), "--part--", ""].join("\r\n");
}
function dispatch(wire, at = now, to = reportAddress) {
  return runtime.dispatchFetch("https://inbox.invalid/", {
    method: "POST", body: JSON.stringify({ wire, to, now: at })
  });
}
async function receive(wire, at, to) {
  const result = await dispatch(wire, at, to);
  expect(result.status).toBe(200);
  return result.json();
}
const rows = async () => (await db.prepare("SELECT * FROM inbox_reports ORDER BY domain").all()).results;
const windows = async () => (await db.prepare("SELECT * FROM inbox_windows ORDER BY digest").all()).results;

describe("isolated aggregate report mailbox", () => {
  it("stores only deduplicated counts and inclusive UTC windows from XML, MIME gzip and single-member ZIP", async () => {
    expect(Object.keys(worker)).toEqual(["email"]);
    expect(await receive(direct(xml()))).toBe(true);
    expect(await receive(attached(gzipSync(xml())))).toBe(false);
    expect(await receive(attached(gzipSync(xml("lab." + domain))))).toBe(true);
    const zip = new JSZip().file("aggregate.xml", xml("notify.lab." + domain));
    expect(await receive(attached(await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }), "application/zip"))).toBe(true);
    const reports = await rows();
    expect(reports.map((r) => r.domain)).toEqual(["lab." + domain, domain, "notify.lab." + domain]);
    for (const record of reports) expect(record).toEqual({
      received_at: now, domain: record.domain, messages: 6, failures: 1, digest: expect.stringMatching(/^[a-f0-9]{64}$/)
    });
    expect(await windows()).toEqual(reports.map(({ digest }) => digest).sort().map((digest) => ({
      digest, begin_utc: Date.parse("2026-12-24T00:00:00Z") / 1000, end_utc: Date.parse("2026-12-24T23:59:59Z") / 1000
    })));
  });
  it("preserves pre-migration counts with unknown dates even on replay", async () => {
    const wire = direct(xml());
    expect(await receive(wire)).toBe(true);
    const reports = await rows();
    await db.prepare("DROP TABLE inbox_windows").run();
    await applySchema();
    await applySchema();
    expect(await receive(wire, now + day)).toBe(false);
    expect(await rows()).toEqual(reports);
    expect(await windows()).toEqual([]);
    expect(await receive(direct(xml(domain, now + day)), now + day)).toBe(true);
    expect(await rows()).toHaveLength(2);
    expect(await windows()).toHaveLength(1);
  });
  it("keeps the first interval across concurrent duplicates and conflicting resubmissions", async () => {
    const wire = direct(xml());
    expect((await Promise.all([receive(wire), receive(wire)])).sort()).toEqual([false, true]);
    const original = await windows();
    expect(original).toHaveLength(1);
    const changed = wire.replace(/<begin>\d+<\/begin>/, `<begin>${original[0].begin_utc + 60}</begin>`);
    expect(await receive(changed)).toBe(false);
    expect(await windows()).toEqual(original);
    expect(await rows()).toHaveLength(1);
  });
  it("preserves the per-domain limit without storing unmatched windows", async () => {
    await db.prepare(`WITH RECURSIVE items(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM items WHERE i<1000)
      INSERT INTO inbox_reports SELECT printf('%064x',i),?,?,1,0 FROM items`).bind(domain, now).run();
    expect(await receive(direct(xml()))).toBe(false);
    expect(await windows()).toEqual([]);
    expect(await receive(direct(xml("lab." + domain)))).toBe(true);
    expect(await windows()).toHaveLength(1);
  });
  it("rolls back the report if the matching window cannot be stored", async () => {
    expect(await receive(direct(xml()))).toBe(true);
    const reports = await rows();
    await db.prepare("CREATE UNIQUE INDEX test_window_conflict ON inbox_windows(end_utc)").run();
    try {
      expect((await dispatch(direct(xml("lab." + domain)))).status).toBe(500);
      expect(await rows()).toEqual(reports);
      expect(await windows()).toHaveLength(1);
    } finally {
      await db.prepare("DROP INDEX test_window_conflict").run();
    }
  });
  it("accepts namespaced reports and prunes stale rows on receipt", async () => {
    expect(await receive(direct(xml().replace("<feedback>", '<feedback xmlns="urn:ietf:params:xml:ns:dmarc-2.0">')))).toBe(true);
    const later = now + 31 * day;
    expect(await receive(direct(xml(domain, later)), later)).toBe(true);
    expect((await rows()).map((r) => r.received_at)).toEqual([later]);
    expect((await windows()).map((r) => r.end_utc)).toEqual([later / 1000 - 3601]);
  });
  it("requires the exact envelope recipient and Cloudflare's first aligned authentication result", async () => {
    const wire = direct(xml());
    expect(await receive(wire, now, "other@example.org")).toBe(false);
    for (const invalid of [
      wire.replace("mx.cloudflare.net", "mx.example.org"), wire.replace("dmarc=pass", "dmarc=fail"),
      wire.replace("header.from=example.org", "header.from=other.test"),
      auth.replace("dmarc=pass", "dmarc=fail") + "\r\n" + wire,
      wire.replace(from, from + "\r\n" + from), wire.replace(auth, "")
    ]) expect(await receive(invalid)).toBe(false);
    expect(await rows()).toEqual([]);
  });
  it("drops unrelated, malformed, ambiguous, stale or unbounded reports without storing anything", async () => {
    const zip = new JSZip().file("one.xml", xml()).file("two.xml", xml());
    expect(await receive(attached(await zip.generateAsync({ type: "nodebuffer" }), "application/zip"))).toBe(false);
    expect(await receive(attached(gzipSync(xml().replace("Example", "a".repeat(150000)))))).toBe(false);
    expect(await receive(attached(Buffer.from([31, 139, 8])))).toBe(false);
    for (const body of [
      xml("mail." + domain), xml(domain, now - 31 * day), xml(domain, now + day), xml().slice(0,-1),
      xml().replace(/<begin>\d+/, `<begin>${now / 1000}`),
      xml().replace(/<begin>\d+/, `<begin>${(now - 8 * day) / 1000}`),
      xml().replace("</end>", ".5</end>"),
      xml().replace("<feedback>", "<!DOCTYPE feedback SYSTEM 'https://example.org/disallowed'><feedback>"),
      xml().replace("</domain>", "</domain><domain>example.org</domain>"),
      xml().replace("<count>3", "<count>1000001"), xml().replace("<spf>fail", "<spf>unknown"),
      xml().replace("<report_id>", "<report_id><test/>")
    ]) expect(await receive(direct(body))).toBe(false);
    expect(await rows()).toEqual([]);
    expect(await windows()).toEqual([]);
  });
});

describe("Cloudflare authentication metadata", () => {
  it("keeps delayed copies of lab fixtures out of reporting and coverage", async () => {
    const sample = xml().replace(/<report_id>[^<]+/, "<report_id>ng-synthetic-0123456789abcdef01-2");
    expect(await receive(direct(sample))).toBe(false);
    expect(await receive(attached(gzipSync(sample)))).toBe(false);
    expect(await rows()).toEqual([]);
    expect(await windows()).toEqual([]);
  });
  it("allows quoted auxiliary metadata without depending on it for a DMARC pass", async () => {
    const wire = direct(xml()).replace("spf=pass", 'dkim=pass header.b="AB+cd/=="; spf=pass');
    expect(await receive(wire)).toBe(true);
    expect(await receive(wire)).toBe(false);
    expect(await rows()).toHaveLength(1);
    expect(await windows()).toHaveLength(1);
  });
  it("requires the first aligned result and rejects ambiguous quoted fields", async () => {
    const wire = direct(xml()).replace("spf=pass", 'dkim=pass header.b="AB+cd/=="; spf=pass');
    for (const value of [
      wire.replace("dmarc=pass", "dmarc=fail"),
      wire.replace("header.from=example.org", "header.from=another.invalid"),
      wire.replace("mx.cloudflare.net", "mx.example.org"),
      wire.replace('AB+cd/=="', "unclosed"),
      wire.replace("header.from=example.org", 'header.from="example.org"'),
      auth.replace("dmarc=pass", "dmarc=fail") + "\r\n" + wire
    ]) {
      expect(await receive(value)).toBe(false);
      expect(await rows()).toEqual([]);
    }
  });
});
