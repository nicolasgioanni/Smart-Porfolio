import { deliveryRetention, pruneDeliveryEvidence } from "./delivery.mjs";
import { createEmailMessages, createVerificationEmailMessage } from "../../functions/_shared/contact/delivery.ts";
import { getJson } from "../../scripts/observability/http.mjs";
import { contactFrom, fingerprint, mailbox, validSender } from "./mailbox.mjs";

const HOUR = 3600000;
const kinds = ["verification", "receipt", "owner"];
function content(kind, from, nonce, now) {
  const contact = {
    firstName: "Controlled",
    lastName: "Probe",
    email: mailbox,
    phone: "",
    message: "Automated authentication check. No action required."
  };
  // Reuse production rendering but never mint a ticket, an actual code or a
  // Contact submission. Every envelope and reply address is fixed.
  const message =
    kind === "verification"
      ? createVerificationEmailMessage(mailbox, "TESTONLY", from, mailbox)
      : createEmailMessages(contact, mailbox, from, mailbox, new Date(now).getUTCFullYear())[
          kind === "receipt" ? 0 : 1
        ];
  return {
    ...message,
    to: [mailbox],
    reply_to: mailbox,
    subject: "[DMARC probe] " + message.subject,
    headers: { "X-Portfolio-Probe": nonce }
  };
}

// Three regular slots/day, plus at most two confirmation slots/day in response
// to explicit authentication failures. A claimed but uncertain send is never retried.
export async function sendProbe(env, { now = Date.now(), fetcher = fetch } = {}) {
  if (env.PROBES_ENABLED !== "true") return "off";
  if (
    !validSender(env.GUARD_FROM) ||
    env.PROBE_TO !== mailbox ||
    !/^re_[A-Za-z0-9_-]{12,180}$/.test(env.PROBE_RESEND_KEY) ||
    !Number.isSafeInteger(now) ||
    now <= 0
  )
    return "blocked";
  const db = env.EVIDENCE_DB,
    day = Math.floor(now / (24 * HOUR)),
    regular = Math.floor(now / (8 * HOUR)) % 3;
  const last = await db
    .prepare(
      `SELECT MAX(created) AS at,
    COUNT(CASE WHEN slot>=? THEN 1 END) AS extra FROM guard_probes WHERE slot>=?`
    )
    .bind(day * 5 + 3, day * 5)
    .first();
  if (!last || last.at > now - 10 * 60000) return "idle";
  let index = regular;
  if (
    last.extra < 2 &&
    (await db
      .prepare(
        `SELECT 1 FROM guard_delivery_events
      WHERE outcome='dmarc' AND event_at BETWEEN ? AND ? LIMIT 1`
      )
      .bind(now - HOUR, now)
      .first())
  )
    index = 3 + last.extra;
  const slot = day * 5 + index,
    kind = kinds[index % 3];
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
  const claim = await db
    .prepare("INSERT OR IGNORE INTO guard_probes(slot,challenge,kind,created) VALUES(?,?,?,?)")
    .bind(slot, await fingerprint(nonce), kind, now)
    .run();
  if (claim.meta?.changes !== 1) return "idle";
  const response = await getJson({
    url: "https://api.resend.com/emails",
    headers: {
      Authorization: "Bearer " + env.PROBE_RESEND_KEY,
      "Content-Type": "application/json",
      "Idempotency-Key": "portfolio-authentication-probe/" + slot
    },
    fetcher: (url, options) =>
      fetcher(url, {
        ...options,
        method: "POST",
        body: JSON.stringify(content(kind, contactFrom(env.GUARD_FROM), nonce, now))
      }),
    redirect: "manual",
    timeout: 8000,
    maxBytes: 4096,
    contentType: /^application\/json(?:;|$)/i,
    acceptResponse: (r) => r.status === 200
  });
  if (typeof response?.id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(response.id))
    throw Error("No send identifier");
  const digest = await fingerprint(response.id);
  await db.batch([
    db.prepare("INSERT INTO guard_sends (id,kind,sent_at,probe) VALUES(?,?,?,1)").bind(digest, kind, now),
    db.prepare("UPDATE guard_probes SET send_id=? WHERE slot=? AND send_id IS NULL").bind(digest, slot)
  ]);
  return "sent";
}
export default {
  async scheduled(_event, env) {
    try {
      const now = Date.now(),
        before = now - deliveryRetention;
      if (env.EVIDENCE_DB) {
        if (!(await pruneDeliveryEvidence({ db: env.EVIDENCE_DB, now }))) throw Error();
        await env.EVIDENCE_DB.prepare("DELETE FROM guard_probes WHERE created<?").bind(before).run();
      }
      console.log(JSON.stringify({ probe: await sendProbe(env, { now }) }));
    } catch {
      throw Error("Controlled delivery check unavailable");
    }
  }
};
