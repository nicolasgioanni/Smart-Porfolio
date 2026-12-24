import { getJson } from "./http.mjs";

const resolvers = ["https://cloudflare-dns.com/dns-query", "https://dns.google/resolve"];
const timeout = 5000;
const maxBytes = 64 * 1024;
const queries = [
  ["dmarc", "_dmarc.mail.nicolasmgioanni.dev", 16],
  ["dmarc-authorization", "mail.nicolasmgioanni.dev._report._dmarc.dmarc.postmarkapp.com", 16],
  ["dmarc-report-mx", "dmarc.postmarkapp.com", 15],
  ["mail-spf", "send.mail.nicolasmgioanni.dev", 16],
  ["mail-dkim", "resend._domainkey.mail.nicolasmgioanni.dev", 16],
  ["mail-return-mx", "send.mail.nicolasmgioanni.dev", 15]
];
export const dnsNames = Object.freeze(queries.map(([name]) => name));

// Each resolver URL and its unauthenticated headers are constructed here.
async function lookup(resolver, name, type, fetcher) {
  const url = new URL(resolver);
  url.search = new URLSearchParams({ name, type: String(type) });
  const result = await getJson({
    url: url.href,
    fetcher,
    headers: { Accept: "application/dns-json" },
    redirect: "manual",
    maxBytes,
    timeout,
    contentType: /^application\/(?:dns-)?json\b/i,
    acceptResponse: (response) => response.status === 200
  });
  if (
    !result ||
    result.TC === true ||
    ![0, 3].includes(result.Status) ||
    (result.Answer !== undefined && !Array.isArray(result.Answer))
  )
    throw Error();
  if (result.Status === 3) return [];
  const answers = result.Answer ?? [];
  if (
    answers.length > 100 ||
    answers.some((a) => !a || typeof a.name !== "string" || !Number.isInteger(a.type) || typeof a.data !== "string")
  )
    throw Error();
  // Unexpected aliases or records prevent an unambiguous read.
  if (answers.some((a) => a.name.toLowerCase().replace(/\.$/, "") !== name || a.type !== type)) throw Error();
  const values = answers.map((a) => (type === 16 ? txt(a.data) : mx(a.data)));
  if (values.some((value) => value === null)) throw Error();
  return values.sort();
}

// DNS JSON presents TXT as one or more quoted character strings.
export function txt(data) {
  if (typeof data !== "string") return null;
  // Google emits unquoted TXT; Cloudflare emits quoted character strings.
  if (!data.startsWith('"')) return data.includes('"') || data.includes("\\") ? null : data;
  const matches = [...data.matchAll(/"((?:[^"\\]|\\["\\])*)"/g)];
  let end = 0;
  for (const match of matches) {
    if (data.slice(end, match.index).trim()) return null;
    end = match.index + match[0].length;
  }
  if (!matches.length || data.slice(end).trim()) return null;
  return matches.map((match) => match[1].replace(/\\(["\\])/g, "$1")).join("");
}
export function dmarc(records) {
  if (records.length !== 1) return null;
  const values = records.filter((v) => /^v=DMARC1(?:\s*;|$)/i.test(v));
  if (values.length !== 1) return null;
  const parts = values[0]
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  const tags = new Map();
  for (const part of parts) {
    const m = /^([a-z][a-z0-9]*)\s*=\s*(.+)$/i.exec(part);
    if (!m || tags.has(m[1].toLowerCase())) return null;
    tags.set(m[1].toLowerCase(), m[2].trim());
  }
  const allowed = new Set(["v", "p", "rua", "adkim", "aspf", "sp"]);
  if ([...tags.keys()].some((tag) => !allowed.has(tag))) return null;
  const policy = tags.get("p")?.toLowerCase();
  const reportingUri = tags.get("rua");
  if (
    tags.get("v")?.toUpperCase() !== "DMARC1" ||
    !["none", "quarantine", "reject"].includes(policy) ||
    !["r", undefined].includes(tags.get("adkim")?.toLowerCase()) ||
    !["r", undefined].includes(tags.get("aspf")?.toLowerCase()) ||
    !["none", undefined].includes(tags.get("sp")?.toLowerCase()) ||
    !/^mailto:re\+[A-Za-z0-9_-]+@dmarc\.postmarkapp\.com$/i.test(reportingUri ?? "")
  )
    return null;
  return { policy, reportingUri };
}
const mx = (value) => value.trim().toLowerCase().replace(/\.$/, "").replace(/\s+/g, " ");
export function dkim(records) {
  if (records.length !== 1) return false;
  const tags = records[0]
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  const keys = tags.map((tag) => /^([a-z][a-z0-9]*)\s*=/i.exec(tag)?.[1]?.toLowerCase());
  if (keys.some((key) => !key) || new Set(keys).size !== keys.length) return false;
  return tags.some((tag) => /^p\s*=\s*[A-Za-z0-9+/]+={0,2}\s*$/i.test(tag));
}
const assessments = {
  "dmarc-authorization": (r) => r.some((v) => /^v=DMARC1\s*;?$/i.test(v ?? "")),
  "dmarc-report-mx": (r) => r.some((v) => mx(v) === "10 inbound.postmarkapp.com"),
  "mail-spf": (r) => {
    const entries = r.filter((v) => /^v=spf1(?:\s|$)/i.test(v ?? ""));
    return entries.length === 1 && /^v=spf1\s+include:amazonses\.com\s+~all$/i.test(entries[0]);
  },
  "mail-dkim": dkim,
  "mail-return-mx": (r) => r.some((v) => mx(v) === "10 feedback-smtp.us-east-1.amazonses.com")
};

export async function observeDns({ fetcher = fetch } = {}) {
  const results = await Promise.all(
    queries.map(async ([check, name, type]) => {
      try {
        const [a, b] = await Promise.all(resolvers.map((resolver) => lookup(resolver, name, type, fetcher)));
        // Disagreement is inconclusive, even when one resolver looks correct.
        if (JSON.stringify(a) !== JSON.stringify(b)) return { check, status: "unavailable" };
        if (check === "dmarc") {
          const parsed = dmarc(a);
          return parsed ? { check, status: "pass", ...parsed } : { check, status: "fail" };
        }
        return { check, status: assessments[check](a) ? "pass" : "fail" };
      } catch {
        return { check, status: "unavailable" };
      }
    })
  );
  const dm = results[0];
  return { findings: results.map(({ check, status }) => ({ check, status })), policy: dm.policy, reportingUri: dm.reportingUri };
}
