import { getJson } from "../../scripts/observability/http.mjs";
import { deliveryRetention, externalSendId } from "./delivery.mjs";
import { contactFrom, mailbox, validSender } from "./mailbox.mjs";

const HOUR = 3600000;
const DAY = 24 * HOUR;

export async function sendMonitorEmail(key, message, idempotencyKey, fetcher) {
  const response = await getJson({
    url: "https://api.resend.com/emails",
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey
    },
    fetcher: (url, options) =>
      fetcher(url, {
        ...options,
        method: "POST",
        body: JSON.stringify(message)
      }),
    redirect: "manual",
    timeout: 8000,
    maxBytes: 4096,
    contentType: /^application\/json(?:;|$)/i,
    acceptResponse: (r) => r.status === 200
  });
  if (typeof response?.id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(response.id))
    throw Error("No send identifier");
  return response.id;
}

function ownerMailbox(to) {
  if (typeof to !== "string" || !/^[a-z0-9]+(?:\.[a-z0-9]+)*@gmail\.com$/.test(to)) return false;
  const length = to.split("@")[0].replaceAll(".", "").length;
  return length >= 6 && length <= 30;
}

// Only this service binding can request an alert. No URLs, recipients or text
// from a summary are ever sent to the provider.
async function overdue(service, now) {
  const report = await getJson({
    url: "https://guard.internal/v1/coverage",
    fetcher: (url, init) => service.fetch(url, init),
    headers: { Accept: "application/json" },
    redirect: "manual",
    timeout: 3000,
    maxBytes: 8192,
    contentType: /^application\/json(?:;|$)/i,
    acceptResponse: (r) => r.status === 200
  });
  const current = Math.floor(now / 1000);
  return (
    report?.version === 1 &&
    report.gap === "overdue" &&
    Number.isSafeInteger(report.asOf) &&
    report.asOf <= current &&
    report.asOf >= current - 2700 &&
    Number.isSafeInteger(report.collected) &&
    report.collected <= report.asOf &&
    report.collected >= current - 86400
  );
}

function content(kind, now) {
  const day = new Date(now).toISOString().slice(0, 10);
  if (kind === "probe") {
    return {
      subject: "[Portfolio] Daily email authentication check · " + day,
      text: "This is your scheduled delivery test for mail.nicolasmgioanni.dev. No action is required. " +
        "Delivery helps test external mail routing. Receiving providers decide whether to send a DMARC aggregate report."
    };
  }
  return {
    subject: "[Portfolio] DMARC reporting gap · " + day,
    text: "At least 48 hours have passed since confirmed mail delivery without corresponding aggregate reporting. " +
      "Check the DMARC reporting panel in your owner dashboard before changing policy. " +
      "Reporting gaps alone do not establish an authentication failure."
  };
}

async function attempt(db, env, kind, now, fetcher) {
  const day = Math.floor(now / DAY);
  const cutoff = now - (kind === "probe" ? 20 : 72) * HOUR;
  // One atomic claim survives concurrent triggers and ambiguous network errors.
  const claim = await db
    .prepare(
      `INSERT INTO external_mail(kind,day,sent_at)
       SELECT ?,?,? WHERE NOT EXISTS (SELECT 1 FROM external_mail WHERE (kind=? AND sent_at>?) OR sent_at>?)
       ON CONFLICT(kind,day) DO NOTHING`
    )
    .bind(kind, day, now, kind, cutoff, now - 600000)
    .run();
  if (claim.meta?.changes !== 1) return "idle";
  try {
    const id = await sendMonitorEmail(
      env.PROBE_RESEND_KEY,
      { from: contactFrom(env.GUARD_FROM), to: [env.EXTERNAL_TO], ...content(kind, now) },
      "portfolio-dmarc/" + kind + "/" + day,
      fetcher
    );
    const registered = await db
      .prepare("UPDATE external_mail SET send_id=? WHERE kind=? AND day=? AND send_id IS NULL")
      .bind(await externalSendId(id, env.EXTERNAL_TO), kind, day)
      .run();
    if (registered.meta?.changes !== 1) throw Error();
    return kind;
  } catch {
    await db
      .prepare("UPDATE external_mail SET failed_at=? WHERE kind=? AND day=? AND send_id IS NULL")
      .bind(now, kind, day)
      .run();
    throw Error("External mail dispatch unconfirmed");
  }
}

// Disabled until the owner mailbox is set. Deliver at most one email on an
// otherwise idle tick, so consecutive scheduled runs cannot burst the sender.
export async function externalTick(env, { now = Date.now(), fetcher = fetch, busy = false } = {}) {
  if (!Number.isSafeInteger(now) || now <= 0 || now > 8640000000000000) return "blocked";
  const db = env.EVIDENCE_DB;
  if (db && env.EXTERNAL_ENABLED !== undefined) {
    await db.prepare("DELETE FROM external_mail WHERE sent_at<?").bind(now - deliveryRetention).run();
  }
  if (env.EXTERNAL_ENABLED !== "true" || env.PROBES_ENABLED !== "true") return "off";
  if (
    !db ||
    !ownerMailbox(env.EXTERNAL_TO) ||
    !validSender(env.GUARD_FROM) ||
    env.PROBE_TO !== mailbox ||
    !/^re_[A-Za-z0-9_-]{12,180}$/.test(env.PROBE_RESEND_KEY)
  )
    return "blocked";
  if (busy) return "idle";
  const result = await attempt(db, env, "probe", now, fetcher);
  if (result === "probe") return result;
  if (!(await overdue(env.REPORT_STATUS, now))) return "idle";
  return attempt(db, env, "alert", now, fetcher);
}
