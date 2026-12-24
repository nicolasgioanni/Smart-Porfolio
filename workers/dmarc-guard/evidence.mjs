import { completedUtcWeeks } from "../../scripts/observability/postmark.mjs";
import { deliveryEvidence } from "./delivery.mjs";
import { historyReview } from "./history.mjs";

const HOUR = 3600000;
const kinds = ["verification", "receipt", "owner"];

// Positive eligibility always comes from a fresh join. Old receipts cannot
// keep a contradicted, missing or stale delivery eligible.
async function verifyPaths(db, guard, record, now) {
  const weeks = completedUtcWeeks(new Date(now));
  const start = Math.max(record.modifiedAt + 1, weeks[0][0]);
  const { results } = await db
    .prepare(
      `SELECT p.created,p.kind,p.received
    FROM guard_probes p JOIN guard_sends s ON s.id=p.send_id AND s.kind=p.kind
    WHERE s.probe=1 AND s.sent_at=p.created AND p.created BETWEEN ? AND ?
    AND p.received BETWEEN p.created AND MIN(p.created+3600000,?)
    AND EXISTS(SELECT 1 FROM guard_delivery_events e WHERE e.send_id=s.id AND e.outcome='delivered'
      AND e.event_at BETWEEN p.created-120000 AND MIN(p.created+3600000,?))
    AND NOT EXISTS(SELECT 1 FROM guard_delivery_events e WHERE e.send_id=s.id AND e.outcome<>'delivered')
    ORDER BY p.created DESC LIMIT 110`
    )
    .bind(start, now, now, now)
    .all();
  if (!Array.isArray(results) || results.length >= 110) throw Error("Probe evidence unavailable");
  const fresh = kinds.every((kind) => results.some((p) => p.kind === kind && p.created >= now - 36 * HOUR));
  const paths = [];
  for (const [week, end] of weeks) {
    if (week <= record.modifiedAt) continue;
    for (const kind of kinds) {
      const found = results.find((p) => p.kind === kind && p.created >= week && p.received < end);
      if (found) paths.push([record.modifiedAt, record.policy, week, kind, found.received]);
    }
  }
  if (paths.length) {
    const values = paths.map(() => "(?,?,?,?,?)").join(",");
    await guard
      .prepare(
        `INSERT INTO guard_receipts(record_modified_at,policy,week_start,kind,verified_at)
      VALUES ${values} ON CONFLICT(record_modified_at,policy,week_start,kind)
      DO UPDATE SET verified_at=excluded.verified_at WHERE verified_at<>excluded.verified_at`
      )
      .bind(...paths.flat())
      .run();
  }
  return { verifiedPaths: paths.length, fresh };
}

export async function examine({ guard, db, record, now }) {
  const delivery = await deliveryEvidence({ db, now, record });
  if (delivery.incidentAt) {
    // The existing guard checks ownership, age and phase again at claim time.
    await guard
      .prepare(
        `INSERT OR IGNORE INTO guard_incidents(id,policy,record_modified_at,confirmed_at,confirmation,open)
      SELECT ?,?,?,?,'confirmed_sender_auth_loss',1 WHERE EXISTS(SELECT 1 FROM guard_state WHERE
        singleton=1 AND owned=1 AND phase='ready' AND policy=? AND modified_at=?)`
      )
      .bind(
        "delivery:" + record.modifiedAt,
        record.policy,
        record.modifiedAt,
        delivery.incidentAt,
        record.policy,
        record.modifiedAt
      )
      .run();
  }
  const history = await historyReview({ db: guard, record, now });
  const paths = await verifyPaths(db, guard, record, now);
  return {
    ...delivery,
    ...paths,
    history,
    eligible:
      delivery.failures === 0 &&
      paths.fresh &&
      paths.verifiedPaths === 6 &&
      history.status === "review" &&
      history.cleanWeeks === 2
  };
}

export async function publishStatus({ guard, now, armed, observation, result, evidence, rollbackReady = false }) {
  const policy = result?.policy ?? observation?.policy ?? "unknown";
  const finding = (key) => {
    const value = observation?.findings.find((x) => x.check === key)?.status;
    return value === "pass" || value === "fail" ? value : "unknown";
  };
  const changed = ["promoted", "rolled_back"].includes(result?.status);
  if (changed) {
    await guard
      .prepare("INSERT OR IGNORE INTO guard_changes(modified_at,recorded_at,event,policy) VALUES(?,?,?,?)")
      .bind(now, now, result.status === "promoted" ? "promoted" : "rollback", policy)
      .run();
  }
  const rows = await guard
    .prepare(
      `SELECT at,kind FROM (
    SELECT confirmed_at AS at, CASE WHEN id LIKE 'delivery:%' THEN 'delivery_failure'
      WHEN confirmation='confirmed_sender_auth_loss' THEN 'auth_loss' ELSE 'operator' END AS kind
    FROM guard_incidents UNION ALL SELECT recorded_at AS at, 'rollback' AS kind FROM guard_changes WHERE event='rollback'
  ) ORDER BY at DESC LIMIT 5`
    )
    .all();
  const incidents = rows.results.map(({ at, kind }) => ({ at: Math.floor(at / 1000), kind }));
  const state = changed
    ? result.status
    : ["drift", "locked"].includes(result?.status)
      ? "locked"
      : ["error", "invalid"].includes(result?.status)
        ? "error"
        : !armed
          ? "observing"
          : result?.status === "blocked" || !rollbackReady || (!evidence?.eligible && policy !== "reject")
            ? "blocked"
            : policy === "reject"
              ? "observing"
              : "ready";
  const monday = completedUtcWeeks(new Date(now))[1][1] + 15 * HOUR;
  const summary = {
    version: 1,
    asOf: Math.floor(now / 1000),
    armed,
    policy,
    spf: finding("mail-spf"),
    dkim: finding("mail-dkim"),
    cleanWeeks: changed
      ? 0
      : evidence?.history?.status === "unavailable"
        ? null
        : (evidence?.history?.cleanWeeks ?? null),
    verifiedPaths: changed ? 0 : (evidence?.verifiedPaths ?? null),
    failures: changed ? 0 : (evidence?.failures ?? null),
    rollbackReady: armed && rollbackReady && !["error", "locked", "rolled_back"].includes(state),
    nextReview:
      armed && ["none", "quarantine"].includes(policy) && !["error", "locked", "rolled_back"].includes(state)
        ? Math.floor((monday > now ? monday : monday + 168 * HOUR) / 1000)
        : null,
    state,
    incidents
  };
  await guard
    .prepare(
      `INSERT INTO guard_status(singleton,observed_at,summary) VALUES(1,?,?)
    ON CONFLICT(singleton) DO UPDATE SET observed_at=excluded.observed_at,summary=excluded.summary
    WHERE excluded.observed_at>=guard_status.observed_at`
    )
    .bind(now, JSON.stringify(summary))
    .run();
}
