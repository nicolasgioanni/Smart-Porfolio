// @vitest-environment node
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { completedUtcWeeks } from "../../scripts/observability/postmark.mjs";

// Entirely synthetic evidence and API responses. No provider calls are possible.
const initialTime = Date.parse("2026-09-01T00:00:00Z");
const firstReview = Date.parse("2026-10-05T15:15:00Z");
const secondReview = Date.parse("2026-11-02T15:15:00Z");
const base = '"v=DMARC1; p=none; rua=mailto:re+fixture@dmarc.postmarkapp.com; adkim=r; aspf=r"';
const initial = {
  content: base,
  modified_on: new Date(initialTime).toISOString()
};
let runtime, db;

beforeAll(async () => {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      sourcefile: "guard-offline-rehearsal.mjs",
      contents: `
        import {runGuard} from './workers/dmarc-guard/control.mjs';
        import {readRecord,changePolicy} from './workers/dmarc-guard/dns.mjs';
        globalThis.fetch=async()=>{throw Error('network forbidden');};
        export default {async fetch(request,env){
          const input=await request.json();
          const config={CF_ZONE_ID:'a'.repeat(32),CF_RECORD_ID:'b'.repeat(32),CF_DNS_TOKEN:'fixture_token_123456789'};
          if(input.badConfig) config.CF_ZONE_ID='../invalid';
          let current={id:'b'.repeat(32),zone_id:'a'.repeat(32),name:'_dmarc.mail.nicolasmgioanni.dev',type:'TXT',...input.record};
          const requests=[];
          const fetcher=async(url,options)=>{
            const u=new URL(url), method=options.method;
            requests.push({method,url:u.href,redirect:options.redirect});
            if(u.origin!=='https://api.cloudflare.com' || options.redirect!=='manual' ||
               options.headers.Authorization!=='Bearer fixture_token_123456789') throw Error('unexpected request');
            const root='/client/v4/zones/'+config.CF_ZONE_ID+'/dns_records';
            if(method==='GET'){
              if(u.pathname!==root || u.searchParams.toString()!==new URLSearchParams({type:'TXT',name:current.name,page:'1',per_page:'100'}).toString()) throw Error('unexpected read');
              return Response.json({success:true,result:[current],result_info:{page:1,total_pages:1,count:1,total_count:1}});
            }
            if(method!=='PATCH' || u.pathname!==root+'/'+config.CF_RECORD_ID || u.search) throw Error('unexpected write');
            const body=JSON.parse(options.body);
            if(Object.keys(body).join(',')!=='content') throw Error('unexpected payload');
            current={...current,content:body.content,modified_on:new Date(input.now+1000).toISOString()};
            if(input.ambiguous) return Response.json({success:false},{status:500});
            return Response.json({success:true,result:current});
          };
          try {
            const record=await readRecord(config,fetcher);
            const result=await runGuard({db:env.GUARD_DB,now:input.now,armed:true,record,
              review:async()=>({status:'review',cleanWeeks:2}),
              change:(previous,next,restore)=>changePolicy(config,previous,next,fetcher,restore)});
            const observed=await readRecord(config,fetcher);
            return Response.json({result,observed,requests});
          } catch { return Response.json({result:{status:'adapter_error'},requests}); }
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
          name: "guard-offline-rehearsal",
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
  const sql = await readFile(new URL("schema.sql", import.meta.url), "utf8");
  for (const statement of sql
    .replace(/^\s*--.*$/gm, "")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean))
    await db.prepare(statement).run();
}, 20000);

beforeEach(async () => {
  const tables = (await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'guard_%'").all())
    .results;
  for (const { name } of tables.filter(({ name }) => name !== "guard_state"))
    await db.prepare(`DELETE FROM ${name}`).run();
  await db.prepare("DELETE FROM guard_state").run();
});
afterAll(async () => {
  await runtime?.dispose();
});

async function run(record, now, options = {}) {
  const response = await runtime.dispatchFetch("https://guard.test/", {
    method: "POST",
    body: JSON.stringify({
      record: {
        content: record.content,
        modified_on: record.modified_on ?? new Date(record.modifiedAt).toISOString()
      },
      now,
      ...options
    })
  });
  expect(response.status).toBe(200);
  return response.json();
}
async function receipts(record, now, count = 6) {
  const rows = completedUtcWeeks(new Date(now)).flatMap(([start]) =>
    ["verification", "receipt", "owner"].map((kind) => [
      record.modifiedAt ?? initialTime,
      record.policy ?? "none",
      start,
      kind,
      start + 1000
    ])
  );
  for (const row of rows.slice(0, count))
    await db
      .prepare("INSERT OR IGNORE INTO guard_receipts VALUES (?,?,?,?,?)")
      .bind(...row)
      .run();
}
async function incident(record, now) {
  await db
    .prepare("INSERT INTO guard_incidents VALUES (?,?,?,?,?,1)")
    .bind("synthetic-incident", record.policy, record.modifiedAt, now, "confirmed_sender_auth_loss")
    .run();
}
function writes(result) {
  return result.requests.filter(({ method }) => method === "PATCH");
}
async function promote(record, now) {
  await receipts(record, now, 5);
  const incomplete = await run(record, now);
  expect(incomplete.result.status).toBe("blocked");
  expect(writes(incomplete)).toHaveLength(0);
  await receipts(record, now);
  const promoted = await run(record, now);
  expect(promoted.result.status).toBe("promoted");
  expect(writes(promoted)).toHaveLength(1);
  expect(promoted.requests.map(({ method }) => method)).toEqual(["GET", "GET", "PATCH", "GET", "GET"]);
  return promoted.observed;
}

describe("offline DNS rollback rehearsal in workerd", () => {
  it("restores the exact implicit-subdomain record after quarantine and refuses to repeat", async () => {
    const quarantine = await promote(initial, firstReview);
    expect(quarantine.content).toBe(base.replace("p=none", "p=quarantine").replace(/"$/, '; sp=none"'));
    const at = firstReview + 120000;
    await incident(quarantine, at);
    const rollback = await run(quarantine, at);
    expect(rollback.result).toEqual({ status: "rolled_back", policy: "none" });
    expect(rollback.observed.content).toBe(base);
    expect(rollback.observed.modifiedAt).toBeGreaterThan(quarantine.modifiedAt);
    expect(rollback.requests.map(({ method }) => method)).toEqual(["GET", "GET", "PATCH", "GET", "GET"]);
    expect(await db.prepare("SELECT phase,owned FROM guard_state").first()).toEqual({ phase: "locked", owned: 0 });
    const repeat = await run(rollback.observed, at + 120000);
    expect(repeat.result).toEqual({ status: "locked", policy: "none" });
    expect(writes(repeat)).toHaveLength(0);
  });

  it("restores the exact quarantine record after reject and refuses to repeat", async () => {
    const quarantine = await promote(initial, firstReview);
    const reject = await promote(quarantine, secondReview);
    expect(reject.content).toBe(quarantine.content.replace("p=quarantine", "p=reject"));
    const at = secondReview + 120000;
    await incident(reject, at);
    const rollback = await run(reject, at);
    expect(rollback.result).toEqual({
      status: "rolled_back",
      policy: "quarantine"
    });
    expect(rollback.observed.content).toBe(quarantine.content);
    expect(rollback.observed.modifiedAt).toBeGreaterThan(reject.modifiedAt);
    expect(writes(rollback)).toHaveLength(1);
    const repeat = await run(rollback.observed, at + 120000);
    expect(repeat.result).toEqual({ status: "locked", policy: "quarantine" });
    expect(writes(repeat)).toHaveLength(0);
  });

  it("locks an ambiguous write without retrying and rejects invalid adapter configuration before requests", async () => {
    const bad = await run(initial, firstReview, { badConfig: true });
    expect(bad.result.status).toBe("adapter_error");
    expect(bad.requests).toEqual([]);
    const quarantine = await promote(initial, firstReview);
    const at = firstReview + 120000;
    await incident(quarantine, at);
    const ambiguous = await run(quarantine, at, { ambiguous: true });
    expect(ambiguous.result.status).toBe("error");
    expect(writes(ambiguous)).toHaveLength(1);
    expect(ambiguous.observed.content).toBe(base);
    expect((await db.prepare("SELECT phase FROM guard_state").first()).phase).toBe("claimed");
    const repeat = await run(ambiguous.observed, at + 120000);
    expect(repeat.result.status).toBe("locked");
    expect(writes(repeat)).toHaveLength(0);
  });
});
