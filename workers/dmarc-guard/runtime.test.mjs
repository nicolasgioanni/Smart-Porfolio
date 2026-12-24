// @vitest-environment node
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { completedUtcWeeks } from "../../scripts/observability/postmark.mjs";

let runtime, db;
const now = Date.parse("2026-10-05T15:15:00Z");
const modifiedAt = Date.parse("2026-09-01T00:00:00Z");
const uri = "mailto:re+fixture@dmarc.postmarkapp.com";
const initial = { policy: "none", modifiedAt, content: `v=DMARC1; p=none; rua=${uri}`, reportingUri: uri };

beforeAll(async () => {
  // This test-only entry calls the scheduler's decision function in workerd.
  // Its adapters are synthetic and no provider credentials or fetches exist.
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      sourcefile: "guard-runtime-fixture.mjs",
      contents: `
    import {runGuard} from './workers/dmarc-guard/control.mjs';
    import {sampleSenderAuth} from './workers/dmarc-guard/sensor.mjs';
    globalThis.fetch=async()=>{throw Error('network forbidden');};
    export default {async fetch(request,env){
      const input=await request.json();
      let record=input.record, changes=0;
      if (input.sensor) {
        const seen=[];
        const fetcher=async(url,options)=>{
          seen.push({url,redirect:options.redirect});
          const name=new URL(url).searchParams.get('name');
          return Response.json({Status:0,Question:[{name,type:16}],
            Authority:[{name:'mail.nicolasmgioanni.dev',type:6,data:'ns.example. hostmaster.example. 1 2 3 4 5'}]},
            {headers:{'Content-Type':'application/dns-json'}});
        };
        const result=await sampleSenderAuth({db:env.GUARD_DB,now:input.now,record,fetcher});
        return Response.json({result,seen});
      }
      const result=await runGuard({db:env.GUARD_DB,now:input.now,armed:input.armed,record,
        review:async()=>({status:'review',cleanWeeks:2}),
        change:async(previous,next)=>{
          changes++;
          const content=previous.content.replace('p='+previous.policy,'p='+next)+
            (previous.policy==='none' && !previous.content.includes('sp=')?'; sp=none':'');
          record={...previous,policy:next,modifiedAt:previous.modifiedAt+1,content};
          return record;
        }});
      return Response.json({result,record,changes});
    }};
  `
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: "es2022"
  });
  runtime = new Miniflare(
    convertV4MiniflareOptions({
      cf: false,
      port: 0,
      workers: [
        {
          name: "guard-test",
          modules: true,
          compatibilityDate: "2026-10-01",
          script: bundle.outputFiles[0].text,
          d1Databases: ["GUARD_DB"]
        }
      ]
    })
  );
  await runtime.ready;
  db = await runtime.getD1Database("GUARD_DB");
  for (const name of ["schema.sql", "sensor.sql", "automation.sql"]) {
    const sql = await readFile(new URL(name, import.meta.url), "utf8");
    for (const statement of sql
      .replace(/^\s*--.*$/gm, "")
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean))
      await db.prepare(statement).run();
  }
}, 20000);
beforeEach(async () => {
  for (const table of ["guard_incidents", "guard_receipts", "guard_state"])
    await db.prepare(`DELETE FROM ${table}`).run();
});
afterAll(async () => {
  await runtime?.dispose();
});

async function run(record = initial, overrides = {}) {
  const response = await runtime.dispatchFetch("https://guard.test/", {
    method: "POST",
    body: JSON.stringify({ record, now, armed: true, ...overrides })
  });
  expect(response.status).toBe(200);
  return response.json();
}
async function receipts(record = initial) {
  for (const [start] of completedUtcWeeks(new Date(now)))
    for (const kind of ["verification", "receipt", "owner"])
      await db
        .prepare("INSERT INTO guard_receipts VALUES (?,?,?,?,?)")
        .bind(record.modifiedAt, record.policy, start, kind, start + 1000)
        .run();
}

describe("DMARC guard on workerd and local D1", () => {
  it("promotes with complete receipts, rolls back a confirmed disruption, and remains locked", async () => {
    await receipts();
    const promotion = await run();
    expect(promotion.result).toEqual({ status: "promoted", policy: "quarantine" });
    expect(promotion.changes).toBe(1);
    expect(promotion.record.content).toContain("sp=none");
    const state = await db.prepare("SELECT * FROM guard_state").first();
    expect(state).toMatchObject({ policy: "quarantine", owned: 1, phase: "ready" });
    expect(JSON.stringify(state)).not.toContain(uri);
    await db
      .prepare("INSERT INTO guard_incidents VALUES (?,?,?,?,?,1)")
      .bind("fixture-incident", "quarantine", promotion.record.modifiedAt, now, "confirmed_sender_auth_loss")
      .run();
    const rollback = await run(promotion.record);
    expect(rollback.result).toEqual({ status: "rolled_back", policy: "none" });
    expect(rollback.changes).toBe(1);
    expect(rollback.record.content).toContain("sp=none");
    const repeated = await run(rollback.record);
    expect(repeated.result).toEqual({ status: "locked", policy: "none" });
    expect(repeated.changes).toBe(0);
  });
  it("disarms cleanly and admits at most one concurrent claim", async () => {
    await receipts();
    expect((await run(initial, { armed: false })).result).toEqual({ status: "disarmed", policy: null });
    expect(await db.prepare("SELECT count(*) AS n FROM guard_state").first()).toEqual({ n: 0 });
    const results = await Promise.all(Array.from({ length: 4 }, () => run()));
    expect(results.filter((item) => item.result.status === "promoted")).toHaveLength(1);
    expect(results.reduce((sum, item) => sum + item.changes, 0)).toBe(1);
  });
  it("confirms sustained sender authentication loss before rolling back", async () => {
    await receipts();
    const promotion = await run();
    const first = await run(promotion.record, { sensor: true });
    expect(first.result).toBe("suspect");
    expect(first.seen).toHaveLength(4);
    expect(first.seen.every((item) => item.redirect === "manual")).toBe(true);
    const later = now + 15 * 60 * 1000;
    const second = await run(promotion.record, { sensor: true, now: later });
    expect(second.result).toBe("incident");
    expect(second.seen).toHaveLength(4);
    const incidents = await db.prepare("SELECT confirmation,open FROM guard_incidents").all();
    expect(incidents.results).toEqual([{ confirmation: "confirmed_sender_auth_loss", open: 1 }]);
    const rollback = await run(promotion.record, { now: later });
    expect(rollback.result).toEqual({ status: "rolled_back", policy: "none" });
    expect((await run(rollback.record, { now: later })).result).toEqual({ status: "locked", policy: "none" });
  });
});

it("runs the actual scheduled entry in workerd with offline provider fixtures", async () => {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      sourcefile: "guard-scheduled-fixture.mjs",
      contents: `
    import worker from './workers/dmarc-guard/index.mjs';
    let requests=[];
    globalThis.fetch=async(url,options={})=>{
      const target=new URL(url); requests.push({host:target.host,method:options.method,redirect:options.redirect});
      if (target.host==='api.cloudflare.com') return Response.json({success:true,
        result:[{id:'b'.repeat(32),zone_id:'a'.repeat(32),name:'_dmarc.mail.nicolasmgioanni.dev',type:'TXT',
          modified_on:'2026-09-01T00:00:00Z',content:'v=DMARC1; p=none; rua=mailto:re+fixture@dmarc.postmarkapp.com'}],
        result_info:{page:1,total_pages:1,count:1,total_count:1}});
      if (!['cloudflare-dns.com','dns.google'].includes(target.host)) throw Error('network forbidden');
      const name=target.searchParams.get('name'),type=Number(target.searchParams.get('type'));
      const values={
        '_dmarc.mail.nicolasmgioanni.dev':'v=DMARC1; p=none; rua=mailto:re+fixture@dmarc.postmarkapp.com',
        'mail.nicolasmgioanni.dev._report._dmarc.dmarc.postmarkapp.com':'v=DMARC1',
        'dmarc.postmarkapp.com':'10 inbound.postmarkapp.com',
        'send.mail.nicolasmgioanni.dev':type===15?'10 feedback-smtp.us-east-1.amazonses.com':'v=spf1 include:amazonses.com ~all',
        'resend._domainkey.mail.nicolasmgioanni.dev':'v=DKIM1; p=YWJj'
      };
      if (!values[name]) throw Error('unexpected DNS query');
      return Response.json({Status:0,Question:[{name,type}],Answer:[{name,type,data:values[name]}]},
        {headers:{'Content-Type':'application/dns-json'}});
    };
    export default {async fetch(request,env){
      requests=[];
      const logs=[],original=console.log;
      console.log=value=>logs.push(JSON.parse(value));
      try {
        await worker.scheduled({}, {GUARD_DB:env.GUARD_DB,GUARD_ARMED:new URL(request.url).searchParams.get('armed'),
          CF_ZONE_ID:'a'.repeat(32),CF_RECORD_ID:'b'.repeat(32),CF_DNS_TOKEN:'fixture_token_1234567890'});
        return Response.json({logs,requests});
      } finally {console.log=original;}
    }};
  `
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: "es2022"
  });
  const scheduledRuntime = new Miniflare(
    convertV4MiniflareOptions({
      cf: false,
      port: 0,
      workers: [
        {
          name: "guard-scheduled-test",
          modules: true,
          compatibilityDate: "2026-10-01",
          script: bundle.outputFiles[0].text,
          d1Databases: ["GUARD_DB"]
        }
      ]
    })
  );
  try {
    await scheduledRuntime.ready;
    const localDb = await scheduledRuntime.getD1Database("GUARD_DB");
    for (const name of ["schema.sql", "sensor.sql", "automation.sql"]) {
      const sql = await readFile(new URL(name, import.meta.url), "utf8");
      for (const statement of sql
        .replace(/^\s*--.*$/gm, "")
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean))
        await localDb.prepare(statement).run();
    }
    const disarmed = await (await scheduledRuntime.dispatchFetch("https://guard.test/?armed=false")).json();
    expect(disarmed.logs).toEqual([{ disarmed: true, status: "pass", policy: "none", checks: 6 }]);
    expect(disarmed.requests).toHaveLength(12);
    expect(disarmed.requests.every((item) => item.host !== "api.cloudflare.com")).toBe(true);
    expect(await localDb.prepare("SELECT count(*) AS n FROM guard_state").first()).toEqual({ n: 0 });
    const armed = await (await scheduledRuntime.dispatchFetch("https://guard.test/?armed=true")).json();
    expect(armed.logs).toHaveLength(1);
    expect(armed.logs[0]).toMatchObject({ policy: "none", sensor: "healthy" });
    expect(["idle", "blocked"]).toContain(armed.logs[0].status);
    expect(armed.requests.filter((item) => item.host === "api.cloudflare.com")).toEqual([
      { host: "api.cloudflare.com", method: "GET", redirect: "manual" }
    ]);
    expect((await localDb.prepare("SELECT policy FROM guard_state").first()).policy).toBe("none");
  } finally {
    await scheduledRuntime.dispose();
  }
}, 20000);
