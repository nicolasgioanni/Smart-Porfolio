import { boundedBytes, summarize, unpack } from "./inbox-report.mjs";

export const reportAddress = "dmarc-reports@check.nicolasmgioanni.dev";
const maxWire = 196608;
const retention = 30 * 86400000;
const reportTypes = new Set([
  "application/xml", "text/xml", "application/gzip", "application/x-gzip",
  "application/zip", "application/x-zip-compressed", "application/octet-stream"
]);

function invalid() {
  throw Error("Invalid aggregate message");
}

// Read headers in wire order. The Workers Headers API folds repeated fields.
// An upstream Authentication-Results field cannot override Cloudflare's first one.
function splitPart(wire) {
  const end = wire.indexOf("\r\n\r\n");
  if (end <= 0 || end > 32768) invalid();
  const headers = new Map();
  for (const line of wire.slice(0, end).replace(/\r\n[ \t]+/g, " ").split("\r\n")) {
    const match = /^([!-9;-~]+):[ \t]*([^\r\n\0]*)$/.exec(line);
    if (!match || line.length > 8192) invalid();
    const key = match[1].toLowerCase();
    if (headers.has(key)) {
      if (["content-type", "content-transfer-encoding", "from"].includes(key)) invalid();
      continue;
    }
    headers.set(key, match[2].trim());
  }
  const content = headers.get("content-type") ?? "";
  return { headers, content, type: content.split(";")[0].trim().toLowerCase(), body: wire.slice(end + 4) };
}

function reporter(headers) {
  const from = (headers.get("from") ?? "").toLowerCase();
  const address = /^[^<>@,]*<([^<>@,]+@[^<>@,]+)>$/.exec(from)?.[1] ?? from;
  const domain = /^[^\s@<>,]+@([a-z0-9.-]+)$/.exec(address)?.[1];
  if (!domain || domain.length > 253 || !domain.includes(".") || domain.split(".").some((s) => !s || s.length > 63))
    invalid();
  const field = (headers.get("authentication-results") ?? "").toLowerCase();
  if (/[^\x20-\x7e\t]|\\/.test(field)) invalid();
  // Other methods can carry quoted values, including a DKIM signature prefix.
  // Mask only bounded property values. Never reinterpret their contents as
  // authentication clauses or relax the exact, unquoted header.from check.
  const unquoted = field.replace(
    /([ \t])([a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)?)="[^"()\\;]{0,1024}"(?=[ \t;]|$)/g,
    (_, space, key) => {
      if (key === "header.from" || key === "dmarc") invalid();
      return space + key + "=opaque";
    }
  );
  if (unquoted.includes('"')) invalid();
  const clean = unquoted.replace(/\([^()]*\)/g, " ");
  const [mx, ...clauses] = clean.split(";").map((s) => s.trim());
  if (mx !== "mx.cloudflare.net" || /[()]/.test(clean)) invalid();
  const auth = clauses.filter((s) => /^dmarc\s*=/.test(s));
  if (auth.length !== 1) invalid();
  const [result, ...parts] = auth[0].split(/\s+/);
  const names = parts.filter((s) => s.startsWith("header.from="));
  if (result !== "dmarc=pass" || names.length !== 1 || names[0] !== "header.from=" + domain) invalid();
  return domain;
}

// Accept one direct report or a single report part and optional explanatory
// text. There is no MIME recursion, external lookup, attachment storage or reply.
function attachment(top) {
  let part = top;
  if (top.type.startsWith("multipart/")) {
    const match = /;\s*boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(top.content);
    const boundary = match?.[1] ?? match?.[2];
    if (!boundary || !/^[A-Za-z0-9'()+_,./:=?-]{1,70}$/.test(boundary)) invalid();
    const pieces = ("\r\n" + top.body).split("\r\n--" + boundary, 11);
    if (pieces.length < 3 || pieces.length > 10 || !pieces.at(-1).startsWith("--")) invalid();
    const reports = [];
    for (const piece of pieces.slice(1, -1)) {
      if (!piece.startsWith("\r\n")) invalid();
      const item = splitPart(piece.slice(2));
      if (item.type.startsWith("multipart/")) invalid();
      if (reportTypes.has(item.type)) reports.push(item);
    }
    if (reports.length !== 1) invalid();
    part = reports[0];
  }
  if (!reportTypes.has(part.type)) invalid();
  const transfer = (part.headers.get("content-transfer-encoding") ?? "7bit").toLowerCase();
  if (transfer === "base64") {
    const encoded = part.body.replace(/[ \t\r\n]/g, "");
    if (!encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) invalid();
    return Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
  }
  if (!["7bit", "8bit"].includes(transfer) || !part.type.endsWith("/xml")) invalid();
  return new TextEncoder().encode(part.body);
}

export async function acceptAggregate(message, env, now = Date.now()) {
  if (message.to !== reportAddress || !Number.isSafeInteger(message.rawSize) ||
    message.rawSize < 1 || message.rawSize > maxWire) return false;
  let domain, messages, failures, begin, end, digest;
  try {
    const raw = await boundedBytes(message.raw, maxWire);
    const top = splitPart(new TextDecoder("utf-8", { fatal: true }).decode(raw));
    const sender = reporter(top.headers);
    const report = summarize(await unpack(attachment(top)), now);
    // A delayed copy of a lab fixture must never become real reporting evidence.
    if (/^ng-synthetic-[0-9a-f]{18}-[012]$/.test(report.id)) return false;
    ({ domain, messages, failures, begin, end } = report);
    const identity = new TextEncoder().encode(JSON.stringify([domain, sender, report.id]));
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", identity));
    digest = Array.from(hash, (v) => v.toString(16).padStart(2, "0")).join("");
  } catch {
    return false;
  }

  // Advisory only. The fixed destination has its own database, no guard
  // bindings, and no way to publish a sender receipt or policy decision.
  const db = env.INBOX_DB;
  const [, inserted] = await db.batch([
    db.prepare("DELETE FROM inbox_reports WHERE received_at < ?").bind(now - retention),
    db.prepare(`INSERT OR IGNORE INTO inbox_reports(digest,domain,received_at,messages,failures)
      SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM inbox_reports WHERE domain=?) < 1000`)
      .bind(digest, domain, now, messages, failures, domain),
    // Only a newly accepted report can supply dates. Keep this immediately
    // after the insert in the same batch so duplicates cannot backfill history.
    db.prepare("INSERT INTO inbox_windows(digest,begin_utc,end_utc) SELECT ?,?,? WHERE changes()=1")
      .bind(digest, begin, end)
  ]);
  return inserted.meta.changes === 1;
}

export default {
  async email(message, env) {
    try {
      await acceptAggregate(message, env);
    } catch {
      throw Error("Aggregate report storage unavailable");
    }
  }
};
