import { getJson } from "../../scripts/observability/http.mjs";

const ORIGIN = "https://api.cloudflare.com/client/v4";
const NAME = "_dmarc.mail.nicolasmgioanni.dev";
const POLICIES = ["none", "quarantine", "reject"];
const MAX_BYTES = 64 * 1024;
const TIMEOUT = 5000;

function fail() {
  throw new Error("DMARC DNS operation unavailable");
}

function config(env) {
  if (
    !/^[a-f0-9]{32}$/.test(env?.CF_ZONE_ID ?? "") ||
    !/^[a-f0-9]{32}$/.test(env?.CF_RECORD_ID ?? "") ||
    !/^[A-Za-z0-9_-]{20,256}$/.test(env?.CF_DNS_TOKEN ?? "")
  )
    fail();
  return { zone: env.CF_ZONE_ID, id: env.CF_RECORD_ID, token: env.CF_DNS_TOKEN };
}

function parseContent(content) {
  if (typeof content !== "string" || content.length > 2048 || !/^[\x20-\x7e]+$/.test(content) || content.includes("\\"))
    fail();
  const text = content.startsWith('"') && content.endsWith('"') ? content.slice(1, -1) : content;
  if (text.includes('"')) fail();
  const tags = new Map();
  const parts = text.split(";");
  if (parts.at(-1).trim() === "") parts.pop();
  for (const part of parts) {
    const match = /^\s*([a-z][a-z0-9]*)\s*=\s*([^\s;]+)\s*$/i.exec(part);
    const key = match?.[1].toLowerCase();
    if (!match || tags.has(key) || !["v", "p", "rua", "adkim", "aspf", "sp"].includes(key)) fail();
    tags.set(key, match[2]);
  }
  const policy = tags.get("p")?.toLowerCase();
  const reportingUri = tags.get("rua");
  if (
    tags.keys().next().value !== "v" ||
    tags.get("v")?.toUpperCase() !== "DMARC1" ||
    !POLICIES.includes(policy) ||
    ![undefined, "r"].includes(tags.get("adkim")?.toLowerCase()) ||
    ![undefined, "r"].includes(tags.get("aspf")?.toLowerCase()) ||
    !(tags.get("sp")?.toLowerCase() === "none" || (policy === "none" && !tags.has("sp"))) ||
    !/^mailto:re\+[A-Za-z0-9_-]+@dmarc\.postmarkapp\.com$/i.test(reportingUri ?? "")
  )
    fail();
  return { policy, reportingUri, hasSubdomainPolicy: tags.has("sp") };
}

function parseRecord(record, cfg) {
  if (
    record?.id !== cfg.id ||
    (record?.zone_id !== undefined && record.zone_id !== cfg.zone) ||
    record?.name !== NAME ||
    record?.type !== "TXT"
  )
    fail();
  const modified = record.modified_on;
  if (typeof modified !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(modified)) fail();
  const modifiedAt = Date.parse(modified);
  if (!Number.isSafeInteger(modifiedAt) || new Date(modifiedAt).toISOString().slice(0, 19) !== modified.slice(0, 19))
    fail();
  const { policy, reportingUri } = parseContent(record.content);
  return { policy, reportingUri, modifiedAt, content: record.content };
}

function addSubdomainPolicy(content) {
  const quoted = content.startsWith('"');
  const text = quoted ? content.slice(1, -1) : content;
  const updated = text.endsWith(";") ? `${text} sp=none;` : `${text}; sp=none`;
  return quoted ? `"${updated}"` : updated;
}

function replacePolicy(content, next) {
  return content.replace(/(^|;)\s*p\s*=\s*(none|quarantine|reject)(?=\s*(?:;|"?$))/i, (match) =>
    match.replace(/(p\s*=\s*)(none|quarantine|reject)/i, `$1${next}`)
  );
}

async function request(url, cfg, fetcher, method = "GET", body) {
  const data = await getJson({
    url,
    fetcher: (target, init) => fetcher(target, { ...init, method, ...(body ? { body: JSON.stringify(body) } : {}) }),
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {})
    },
    redirect: "manual",
    timeout: TIMEOUT,
    maxBytes: MAX_BYTES,
    contentType: /^application\/json(?:\s*;|$)/i,
    acceptResponse(response) {
      let headerBytes = 0;
      for (const [name, value] of response.headers) headerBytes += name.length + value.length;
      return response.status === 200 && headerBytes <= 16384;
    }
  });
  if (data?.success !== true) fail();
  return data;
}

async function read(cfg, fetcher) {
  const url = new URL(`${ORIGIN}/zones/${cfg.zone}/dns_records`);
  url.search = new URLSearchParams({ type: "TXT", name: NAME, page: "1", per_page: "100" });
  const data = await request(url.href, cfg, fetcher);
  const info = data.result_info;
  if (
    !Array.isArray(data.result) ||
    data.result.length !== 1 ||
    info?.page !== 1 ||
    info?.total_pages !== 1 ||
    info?.count !== 1 ||
    info?.total_count !== 1
  )
    fail();
  return parseRecord(data.result[0], cfg);
}

export async function readRecord(env, fetcher = fetch) {
  try {
    return await read(config(env), fetcher);
  } catch {
    return fail();
  }
}

export async function changePolicy(env, previous, next, fetcher = fetch, restoreContent = undefined) {
  try {
    const cfg = config(env);
    const current = await read(cfg, fetcher);
    if (
      !previous ||
      current.content !== previous.content ||
      current.modifiedAt !== previous.modifiedAt ||
      current.policy !== previous.policy ||
      current.reportingUri !== previous.reportingUri ||
      Math.abs(POLICIES.indexOf(current.policy) - POLICIES.indexOf(next)) !== 1 ||
      !POLICIES.includes(next)
    )
      fail();
    let content = replacePolicy(current.content, next);
    if (!parseContent(current.content).hasSubdomainPolicy && next === "quarantine")
      content = addSubdomainPolicy(content);
    if (restoreContent !== undefined) {
      if (POLICIES.indexOf(next) !== POLICIES.indexOf(current.policy) - 1 || typeof restoreContent !== "string") fail();
      const restored = parseContent(restoreContent);
      if (
        restored.policy !== next ||
        restored.reportingUri !== current.reportingUri ||
        (restoreContent !== content &&
          !(next === "none" && !restored.hasSubdomainPolicy && addSubdomainPolicy(restoreContent) === content))
      )
        fail();
      content = restoreContent;
    }
    if (content === current.content || parseContent(content).policy !== next) fail();
    const url = `${ORIGIN}/zones/${cfg.zone}/dns_records/${cfg.id}`;
    const updated = await request(url, cfg, fetcher, "PATCH", { content });
    const patchRecord = parseRecord(updated.result, cfg);
    if (patchRecord.content !== content || patchRecord.modifiedAt <= current.modifiedAt) fail();
    const verified = await read(cfg, fetcher);
    if (verified.content !== content || verified.modifiedAt !== patchRecord.modifiedAt || verified.policy !== next)
      fail();
    return verified;
  } catch {
    return fail();
  }
}
