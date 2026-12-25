import { completedUtcWeeks } from "../../scripts/observability/postmark.mjs";

// Advisory data only. No mutation, credential, DNS operation or promotion decision.
const DAY = 86400000;
const seconds = (ms) => Math.floor(ms / 1000);
const time = (value, now) => Number.isSafeInteger(value) && value >= 1000 && value <= now;
const names = { root: "nicolasmgioanni.dev", lab: "lab.nicolasmgioanni.dev", notify: "notify.lab.nicolasmgioanni.dev" };

async function history(db, now) {
  // Hide incomplete or replaced collections, even during a scheduled sweep.
  const row = await db
    .prepare(
      `SELECT data FROM guard_report_history h JOIN guard_state s ON s.singleton=h.singleton
     WHERE h.singleton=1 AND h.lease IS NULL AND json_extract(data,'$.modifiedAt')=s.modified_at
       AND json_extract(data,'$.record')=s.record_digest`
    )
    .first();
  if (!row || typeof row.data !== "string" || row.data.length > 262144) return null;
  const { version, modifiedAt, since, completed, pending, reports } = JSON.parse(row.data);
  if (
    version !== 1 ||
    pending !== null ||
    !time(completed, now) ||
    !time(since, completed) ||
    !time(modifiedAt, completed) ||
    !Array.isArray(reports) ||
    reports.length > 400 ||
    reports.some(
      (r) =>
        !time(r.begin, completed) ||
        !time(r.end, completed + 1000) ||
        r.end <= r.begin ||
        r.end - r.begin > 7 * DAY + 1000 ||
        !["clean", "suspect", "unknown"].includes(r.state)
    )
  )
    return null;
  const start = Math.max(modifiedAt + 1, since);
  return {
    start,
    completed,
    reports,
    eligible: completedUtcWeeks(new Date(now)).filter(([begin]) => begin >= start).length
  };
}

async function deliveries(db, now) {
  const { results } = await db
    .prepare(
      `SELECT kind,sent_at,send_id IS NOT NULL AS accepted,delivered_at,failed_at FROM external_mail
     WHERE sent_at BETWEEN ? AND ? ORDER BY sent_at DESC LIMIT 50`
    )
    .bind(now - 24 * DAY, now)
    .all();
  if (!Array.isArray(results) || results.length >= 50) return null;
  const probe = results.find((row) => row.kind === "probe");
  const alert = results.find((row) => row.kind === "alert" && row.accepted && !row.failed_at);
  const external = !probe
    ? "none"
    : probe.failed_at
      ? "failed"
      : !probe.accepted
        ? "pending"
        : probe.delivered_at
          ? "delivered"
          : "sent";
  const after = now - 14 * DAY;
  // Ordinary contact deliveries and independent external probes. Ignore internal
  // probes and warnings so that a warning cannot trigger another one.
  const { results: real } = await db
    .prepare(
      `SELECT min(e.event_at) AS at FROM guard_sends s JOIN guard_delivery_events e ON e.send_id=s.id
     WHERE s.probe=0 AND s.sent_at BETWEEN ? AND ? AND e.outcome='delivered' AND e.event_at BETWEEN ? AND ?
       AND NOT EXISTS(SELECT 1 FROM guard_delivery_events f WHERE f.send_id=s.id AND f.outcome<>'delivered')
     GROUP BY s.id LIMIT 1501`
    )
    .bind(after - DAY, now, after, now)
    .all();
  if (!Array.isArray(real) || real.length > 1500) return null;
  const confirmed = results
    .filter(
      (r) => r.kind === "probe" && r.accepted && !r.failed_at && time(r.delivered_at, now) && r.delivered_at >= after
    )
    .map((r) => r.delivered_at);
  return {
    external,
    externalAt: probe ? seconds(probe.sent_at) : null,
    alertAt: alert ? seconds(alert.sent_at) : null,
    dates: confirmed.concat(real.map((r) => r.at))
  };
}

async function totals(db, now) {
  const { results } = await db
    .prepare(
      `SELECT domain,COUNT(*) AS reports,SUM(messages) AS messages,SUM(failures) AS failures
     FROM inbox_reports WHERE received_at BETWEEN ? AND ? GROUP BY domain LIMIT 4`
    )
    .bind(now - 14 * DAY, now)
    .all();
  if (!Array.isArray(results) || results.length > 3) return null;
  const inbox = {};
  for (const [key, domain] of Object.entries(names)) {
    const { reports, messages, failures } = results.find((row) => row.domain === domain) ?? {
      reports: 0,
      messages: 0,
      failures: 0
    };
    if (
      ![reports, messages, failures].every((v) => Number.isSafeInteger(v) && v >= 0 && v <= 1e12) ||
      failures > messages ||
      reports > messages
    )
      return null;
    inbox[key] = { reports, messages, failures };
  }
  return inbox;
}

// "Covered" means an aggregate interval includes the delivery time, not
// attribution of an individual message to any reporting organization.
function reportGap(data, mail, now) {
  if (!data || !mail || now - data.completed > DAY) return "unavailable";
  const dates = mail.dates.filter((at) => time(at, now) && at >= data.start);
  if (!dates.length) return "no_traffic";
  const intervals = data.reports.map(({ begin, end }) => [begin, end]).sort(([a], [b]) => a - b);
  let index = 0,
    end = 0,
    waiting = false;
  for (const at of dates.sort((a, b) => a - b)) {
    while (index < intervals.length && intervals[index][0] <= at) end = Math.max(end, intervals[index++][1]);
    if (end > at) continue;
    // A sweep after the grace period, not just the clock, must confirm the gap.
    if (data.completed - at >= 2 * DAY) return "overdue";
    waiting = true;
  }
  return waiting ? "waiting" : "covered";
}

export async function coverage(env, now) {
  const [data, mail, inbox] = await Promise.all([
    history(env.GUARD_DB, now).catch(() => null),
    deliveries(env.EVIDENCE_DB, now).catch(() => null),
    totals(env.INBOX_DB, now).catch(() => null)
  ]);
  return {
    version: 1,
    asOf: seconds(now),
    since: data ? seconds(data.start) : null,
    collected: data ? seconds(data.completed) : null,
    reports: data?.reports.length ?? null,
    issues: data?.reports.filter((r) => r.state === "suspect").length ?? null,
    unknown: data?.reports.filter((r) => r.state === "unknown").length ?? null,
    eligibleWeeks: data?.eligible ?? null,
    external: mail?.external ?? "unavailable",
    externalAt: mail?.externalAt ?? null,
    gap: reportGap(data, mail, now),
    alertAt: mail?.alertAt ?? null,
    inbox
  };
}
