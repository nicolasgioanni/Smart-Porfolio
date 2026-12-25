import { completedUtcWeeks } from "../../scripts/observability/postmark.mjs";
import { completedHistoryReview } from "./history.mjs";

const week = 7 * 86400;
const localHour = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" });

// US DST changes on Sunday. Measure the offset at Monday noon UTC.
function periodDue(now) {
  const end = completedUtcWeeks(new Date(now))[1][1] / 1000;
  const offset = 12 - Number(localHour.format(new Date((end + 12 * 3600) * 1000)));
  if (offset !== 4 && offset !== 5) throw Error("Unknown reporting timezone");
  return { end, due: end + (9 + offset) * 3600 + 17 * 60 };
}

function valid(row, now) {
  if (!row || ![row.at, row.periodEnd, row.sourceAt].every((t) => Number.isSafeInteger(t) && t > 0 && t <= now))
    return false;
  const { end, due } = periodDue(row.at * 1000);
  const current = periodDue(now * 1000);
  return (
    row.periodEnd === end &&
    row.at >= due &&
    row.periodEnd === (now >= current.due ? current.end : current.end - week) &&
    now - row.at <= 8 * 86400 &&
    row.sourceAt >= end &&
    row.sourceAt <= row.at &&
    row.at - row.sourceAt <= 86400 &&
    ["none", "quarantine", "reject"].includes(row.policy) &&
    ((row.status === "review" && row.cleanWeeks === 2) ||
      (row.status === "investigate" && row.cleanWeeks === 0) ||
      (row.status === "insufficient" && [0, 1].includes(row.cleanWeeks)))
  );
}

// On the first eligible tick, request fresh evidence even if the ordinary
// six-hour interval has not elapsed. Never disturb a sweep already in progress.
export async function weeklyDue(db, now) {
  const { end, due } = periodDue(now);
  if (Math.floor(now / 1000) < due) return false;
  const prior = await db.prepare("SELECT period_end FROM guard_weekly WHERE singleton=1").first();
  return !prior || prior.period_end < end;
}

// Run on the existing collection tick, independently of DNS enforcement. Only a
// complete sweep for the current record can publish. Race-safe and catch-up safe.
export async function publishWeekly({ db, record, now }) {
  const { end, due } = periodDue(now);
  const at = Math.floor(now / 1000);
  if (at < due) return "early";
  const prior = await db.prepare("SELECT period_end FROM guard_weekly WHERE singleton=1").first();
  if (prior && prior.period_end >= end) return "current";
  const { status, cleanWeeks, completedAt } = await completedHistoryReview({ db, record, now });
  if (completedAt !== now) return "waiting";
  const sourceAt = Math.floor(completedAt / 1000);
  const policy = record.policy;
  if (!valid({ at, periodEnd: end, sourceAt, policy, status, cleanWeeks }, at)) return "waiting";
  const written = await db
    .prepare(
      `INSERT INTO guard_weekly(singleton,period_end,observed_at,source_at,policy,status,clean_weeks)
      SELECT 1,?,?,?,?,?,? FROM guard_report_history WHERE singleton=1 AND lease IS NULL
      AND json_extract(data,'$.completed')=? AND json_type(data,'$.pending')='null'
      ON CONFLICT(singleton) DO UPDATE SET period_end=excluded.period_end,observed_at=excluded.observed_at,
      source_at=excluded.source_at,policy=excluded.policy,status=excluded.status,clean_weeks=excluded.clean_weeks
      WHERE excluded.period_end>guard_weekly.period_end RETURNING period_end`
    )
    .bind(end, at, sourceAt, policy, status, cleanWeeks, completedAt)
    .first();
  return written ? "published" : "waiting";
}

export async function readWeekly(db, now) {
  const row = await db
    .prepare(
      "SELECT period_end AS periodEnd, observed_at AS at, source_at AS sourceAt, policy, status, clean_weeks AS cleanWeeks FROM guard_weekly WHERE singleton=1"
    )
    .first();
  if (!valid(row, Math.floor(now / 1000))) return null;
  const { periodEnd, at, sourceAt, policy, status, cleanWeeks } = row;
  return { version: 1, at, periodEnd, sourceAt, policy, status, cleanWeeks };
}
