import { fingerprint as hex, mailbox as PROBE_DESTINATION, matchesSender, validSender } from "./mailbox.mjs";

// A standalone Worker: do not bind DNS credentials or route it through the guard.
const encoder = new TextEncoder();
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// Keep both full UTC weeks, the current partial week and a cleanup margin.
export const deliveryRetention = 24 * DAY;
const MAX_BODY = 32 * 1024;
const reply = (status) =>
  new Response(null, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
const hashPattern = /^[a-f0-9]{64}$/;

function decode64(value) {
  if (
    typeof value !== "string" ||
    value.length > 256 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)
  )
    throw new Error("base64");
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}
async function verified(request, body, secret, now) {
  const id = request.headers.get("svix-id"),
    timestamp = request.headers.get("svix-timestamp"),
    signatures = request.headers.get("svix-signature");
  if (
    !id ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(id) ||
    !timestamp ||
    !/^\d{1,12}$/.test(timestamp) ||
    Math.abs(now - Number(timestamp) * 1000) > 5 * 60 * 1000 ||
    !signatures ||
    signatures.length > 1024 ||
    typeof secret !== "string" ||
    !secret.startsWith("whsec_")
  )
    return null;
  const keyBytes = decode64(secret.slice(6));
  if (keyBytes.length < 16 || keyBytes.length > 64) return null;
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const prefix = encoder.encode(`${id}.${timestamp}.`);
  const signed = new Uint8Array(prefix.length + body.length);
  signed.set(prefix);
  signed.set(body, prefix.length);
  for (const item of signatures.split(" ")) {
    if (!item.startsWith("v1,")) continue;
    try {
      const signature = decode64(item.slice(3));
      if (signature.length === 32 && (await crypto.subtle.verify("HMAC", key, signature, signed))) return id;
    } catch {
      /* reject malformed candidate */
    }
  }
  return null;
}
async function readBody(request) {
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_BODY)) throw new Error("length");
  if (!request.body) throw new Error("body");
  const reader = request.body.getReader(),
    chunks = [];
  let size = 0;
  const deadline = Date.now() + 5000;
  try {
    while (true) {
      let timer;
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        void reader.cancel();
        throw new Error("timeout");
      }
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), remaining);
      });
      let part;
      try {
        part = await Promise.race([reader.read(), timeout]);
      } catch (error) {
        void reader.cancel();
        throw error;
      } finally {
        clearTimeout(timer);
      }
      const { value, done } = part;
      if (done) break;
      size += value.length;
      if (size > MAX_BODY) {
        await reader.cancel();
        throw new Error("body");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  return body;
}
function classify(event, from, now) {
  const data = event?.data;
  if (
    !event ||
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    typeof data.email_id !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(data.email_id) ||
    !Array.isArray(data.to) ||
    data.to.length !== 1 ||
    typeof data.to[0] !== "string" ||
    data.to[0].length > 320 ||
    typeof event.created_at !== "string" ||
    event.created_at.length > 64
  )
    return null;
  if (!matchesSender(data.from, from)) return { outcome: "ignored" };
  const at = Date.parse(event.created_at);
  if (!Number.isSafeInteger(at) || at <= 0 || at > now + 5 * 60 * 1000 || at < now - deliveryRetention) return null;
  if (event.type === "email.sent") {
    const subject = data.subject;
    const kind =
      subject === "Your contact verification code"
        ? "verification"
        : subject === "I received your message!"
          ? "receipt"
          : typeof subject === "string" && /^New contact request from [^\r\n]{1,200}$/.test(subject)
            ? "owner"
            : null;
    const sent =
      typeof data.created_at === "string" && data.created_at.length <= 64 ? Date.parse(data.created_at) : NaN;
    if (!kind) return { outcome: "ignored" };
    return Number.isSafeInteger(sent) && sent > 0 && sent >= now - deliveryRetention && sent <= at + 120000
      ? { id: data.email_id, at: sent, outcome: "sent", kind }
      : null;
  }
  if (event.type === "email.delivered") return { id: data.email_id, at, outcome: "delivered" };
  if (
    event.type !== "email.bounced" ||
    !data.bounce ||
    typeof data.bounce.message !== "string" ||
    data.bounce.message.length > 4096
  )
    return null;
  // Only an explicit permanent SMTP rejection naming DMARC counts. Ambiguous
  // provider summaries are ordinary bounces, never rollback authorization.
  const message = data.bounce.message;
  const dmarc =
    data.bounce.type === "Permanent" &&
    /\b5\d\d\s+5\.7\.\d+\b/.test(message) &&
    /\bdmarc\b/i.test(message) &&
    /\b(?:reject(?:ed|ion)?|fail(?:ed|ure)?)\b/i.test(message) &&
    !/\b(?:not|no|without|unrelated|unconfirmed)\b/i.test(message);
  return { id: data.email_id, at, outcome: dmarc ? "dmarc" : "bounce" };
}

// Bind an external delivery to its exact recipient without storing an address,
// giving the webhook a recipient secret or matching a guard message identifier.
export const externalSendId = (id, to) => hex(JSON.stringify([id, to]));

async function recordExternal(db, event, to, now) {
  const delivered = event.outcome === "delivered";
  const result = await db
    .prepare(
      `UPDATE external_mail SET delivered_at=COALESCE(delivered_at,?), failed_at=COALESCE(failed_at,?)
      WHERE send_id=? AND sent_at BETWEEN ? AND ?`
    )
    .bind(
      delivered ? event.at : null,
      delivered ? null : event.at,
      await externalSendId(event.id, to),
      now - deliveryRetention,
      event.at + 120000
    )
    .run();
  return result?.meta?.changes === 1;
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== "/resend") return reply(404);
    if (request.method !== "POST") return reply(405);
    if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get("content-type") ?? ""))
      return reply(415);
    if (!env?.EVIDENCE_DB || !validSender(env.GUARD_FROM)) return reply(503);
    try {
      const now = Date.now(),
        body = await readBody(request);
      const eventId = await verified(request, body, env.RESEND_WEBHOOK_SECRET, now);
      if (!eventId) return reply(401);
      const payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
      const event = classify(payload, env.GUARD_FROM, now);
      if (!event) return reply(400);
      if (event.outcome === "ignored") return reply(200);
      const db = env.EVIDENCE_DB,
        id = await hex(event.id),
        eventHash = await hex(eventId);
      if (event.outcome === "sent") {
        await db
          .prepare("INSERT OR IGNORE INTO guard_sends (id,kind,sent_at,probe) VALUES (?,?,?,0)")
          .bind(id, event.kind, event.at)
          .run();
        if (!(await pruneDeliveryEvidence({ db, now }))) return reply(503);
        return reply(200);
      }
      const result = await db
        .prepare(
          `INSERT OR IGNORE INTO guard_delivery_events(event_id,send_id,event_at,outcome)
        SELECT ?,id,?,? FROM guard_sends WHERE id=? AND sent_at BETWEEN ? AND ? AND (probe=0 OR ?=1)`
        )
        .bind(
          eventHash,
          event.at,
          event.outcome,
          id,
          now - deliveryRetention,
          event.at + 120000,
          payload.data.to[0] === PROBE_DESTINATION ? 1 : 0
        )
        .run();
      if (result?.meta?.changes !== 1) {
        const known = await db
          .prepare(
            `SELECT 1 AS known WHERE EXISTS (SELECT 1 FROM guard_delivery_events WHERE event_id=?)
          OR EXISTS (SELECT 1 FROM guard_sends WHERE id=?)`
          )
          .bind(eventHash, id)
          .first();
        if (known) return reply(200);
        // Unknown sends may be signed events arriving before registration.
        return reply((await recordExternal(db, event, payload.data.to[0], now)) ? 200 : 503);
      }
      // Bounded age retention; no message body, address or diagnostic is persisted.
      if (!(await pruneDeliveryEvidence({ db, now }))) return reply(503);
      return reply(200);
    } catch {
      return reply(503);
    }
  }
};

export async function deliveredProbe({ db, id } = {}) {
  if (!db || !hashPattern.test(id ?? "")) return false;
  try {
    return !!(await db
      .prepare(
        `SELECT s.id FROM guard_sends s WHERE s.id=? AND s.probe=1
      AND EXISTS (SELECT 1 FROM guard_delivery_events e WHERE e.send_id=s.id AND e.outcome='delivered')
      AND NOT EXISTS (SELECT 1 FROM guard_delivery_events e WHERE e.send_id=s.id AND e.outcome IN ('bounce','dmarc'))`
      )
      .bind(id)
      .first());
  } catch {
    return false;
  }
}

export async function deliveryEvidence({ db, now, record } = {}) {
  const empty = { failures: null, incidentAt: null };
  if (
    !db ||
    !Number.isSafeInteger(now) ||
    !["none", "quarantine", "reject"].includes(record?.policy) ||
    !Number.isSafeInteger(record.modifiedAt) ||
    record.modifiedAt <= 0 ||
    record.modifiedAt > now
  )
    return empty;
  try {
    const date = new Date(now);
    const monday = Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate() - ((date.getUTCDay() + 6) % 7)
    );
    const start = Math.max(record.modifiedAt, monday - 14 * 24 * HOUR);
    // A contradictory signed delivery blocks promotion. It cannot attest a disruption.
    const row = await db
      .prepare(
        `WITH failures AS (
      SELECT s.id,s.probe,s.sent_at,MAX(e.event_at) AS event_at FROM guard_sends s
      JOIN guard_delivery_events e ON e.send_id=s.id AND e.outcome='dmarc'
      WHERE s.sent_at BETWEEN ? AND ? AND e.event_at BETWEEN ? AND ?
      GROUP BY s.id,s.probe,s.sent_at
    ), corroborated AS (
      SELECT * FROM failures f WHERE probe=1
      AND NOT EXISTS (SELECT 1 FROM guard_delivery_events d WHERE d.send_id=f.id AND d.outcome='delivered')
    ) SELECT COUNT(*) AS failures,
      CASE WHEN ? <> 'none' AND (SELECT MAX(sent_at)-MIN(sent_at) FROM corroborated WHERE sent_at>=? AND event_at>=?)>=600000
      THEN (SELECT MAX(event_at) FROM corroborated WHERE sent_at>=? AND event_at>=?) ELSE NULL END AS incident_at FROM failures`
      )
      .bind(start, now, start, now, record.policy, now - HOUR, now - HOUR, now - HOUR, now - HOUR)
      .first();
    return {
      failures: Number.isSafeInteger(row?.failures) && row.failures >= 0 ? row.failures : null,
      incidentAt:
        Number.isSafeInteger(row?.incident_at) &&
        row.incident_at >= Math.max(record.modifiedAt, now - HOUR) &&
        row.incident_at <= now
          ? row.incident_at
          : null
    };
  } catch {
    return empty;
  }
}

// May be called from the guard's scheduled task even if no webhook arrives.
export async function pruneDeliveryEvidence({ db, now } = {}) {
  if (!db || !Number.isSafeInteger(now) || now <= 0) return false;
  try {
    await db.batch([
      db.prepare("DELETE FROM guard_delivery_events WHERE event_at<?").bind(now - deliveryRetention),
      db.prepare("DELETE FROM guard_sends WHERE sent_at<?").bind(now - deliveryRetention)
    ]);
    return true;
  } catch {
    return false;
  }
}
