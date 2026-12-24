import { hashRecord } from "./identity.mjs";
import { completedUtcWeeks } from "../../scripts/observability/postmark.mjs";

const policies = ["none", "quarantine", "reject"];
const kinds = ["verification", "receipt", "owner"];
const WEEK = 7 * 24 * 60 * 60 * 1000;
const outcome = (status, policy = null) => ({ status, policy });
const integer = (value) => Number.isSafeInteger(value) && value > 0;
const unquote = (content) => (content.startsWith('"') && content.endsWith('"') ? content.slice(1, -1) : content);

// The adapter verifies DNS identity and checks the entire previous record before
// and after writing. Cloudflare has no atomic conditional update: a concurrent
// external edit between the pre-write read and write cannot be ruled out.
function validRecord(record, now) {
  if (
    !record ||
    !policies.includes(record.policy) ||
    !integer(record.modifiedAt) ||
    record.modifiedAt > now ||
    typeof record.content !== "string" ||
    record.content.length > 2048 ||
    /[\r\n]/.test(record.content) ||
    typeof record.reportingUri !== "string" ||
    !/^mailto:re\+[A-Za-z0-9_-]+@dmarc\.postmarkapp\.com$/i.test(record.reportingUri)
  )
    return false;
  const fields = unquote(record.content)
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean);
  if (fields[0]?.toLowerCase() !== "v=dmarc1") return false;
  const policy = fields.filter((field) => /^p\s*=/i.test(field));
  const rua = fields.filter((field) => /^rua\s*=/i.test(field));
  return (
    policy.length === 1 &&
    policy[0].toLowerCase().replace(/\s/g, "") === "p=" + record.policy &&
    rua.length === 1 &&
    rua[0].replace(/^rua\s*=\s*/i, "") === record.reportingUri
  );
}
function same(state, record, hash) {
  return state.policy === record.policy && state.modified_at === record.modifiedAt && state.record_digest === hash;
}
function onlyPolicyChanged(before, after, next) {
  const content = unquote(before.content),
    actual = unquote(after.content);
  const expected = content.replace(/(^|;)\s*p\s*=\s*(?:none|quarantine|reject)(?=\s*(?:;|$))/i, (match) =>
    match.replace(/(p\s*=\s*)(?:none|quarantine|reject)/i, (_, prefix) => prefix + next)
  );
  const implicitSubdomains =
    before.policy === "none" && next === "quarantine" && !content.split(";").some((field) => /^\s*sp\s*=/i.test(field));
  const preservesSubdomains =
    implicitSubdomains &&
    (expected.endsWith(";") ? actual === expected + " sp=none;" : actual === expected + "; sp=none");
  return (
    (implicitSubdomains ? preservesSubdomains : actual === expected) &&
    after.reportingUri === before.reportingUri &&
    after.policy === next &&
    after.modifiedAt > before.modifiedAt
  );
}
async function update(db, sql, ...params) {
  const result = await db
    .prepare(sql)
    .bind(...params)
    .run();
  return result?.meta?.changes === 1;
}

// No endpoint or network is defined here. change(previous,next) must perform the
// pre/post-write checks described above and return the verified DNS record.
// A claimed operation is never replayed: an uncertain outcome requires manual
// reconciliation, because an outside edit cannot safely be attributed to us.
export async function runGuard({ db, now, armed, record, review, change } = {}) {
  if (armed !== true) return outcome("disarmed");
  const policy = policies.includes(record?.policy) ? record.policy : null;
  if (!integer(now) || !validRecord(record, now) || !db || typeof review !== "function" || typeof change !== "function")
    return outcome("invalid", policy);
  try {
    const hash = await hashRecord(record);
    if (record.policy === "none")
      await db
        .prepare(
          `INSERT OR IGNORE INTO guard_state
      (singleton,policy,modified_at,record_digest,previous_policy,owned,phase) VALUES (1,?,?,?,NULL,0,'ready')`
        )
        .bind(record.policy, record.modifiedAt, hash)
        .run();
    const state = await db.prepare("SELECT * FROM guard_state WHERE singleton=1").first();
    if (!state) return outcome("blocked", policy);
    if (state.phase !== "ready") return outcome("locked", policy);
    if (!same(state, record, hash)) return outcome("drift", policy);
    const incidents = (await db.prepare("SELECT * FROM guard_incidents WHERE open=1 LIMIT 101").all()).results;
    if (!Array.isArray(incidents) || incidents.length > 100) return outcome("blocked", policy);
    if (incidents.length) {
      const index = policies.indexOf(record.policy);
      const valid = (incident) =>
        ["operator_confirmed_delivery_disruption", "confirmed_sender_auth_loss"].includes(incident.confirmation) &&
        incident.policy === record.policy &&
        incident.record_modified_at === record.modifiedAt &&
        integer(incident.confirmed_at) &&
        incident.confirmed_at >= record.modifiedAt &&
        incident.confirmed_at <= now &&
        now - incident.confirmed_at <= 60 * 60 * 1000;
      if (!state.owned || index < 1 || state.previous_policy !== policies[index - 1] || !incidents.every(valid))
        return outcome("blocked", policy);
      const claimed = await update(
        db,
        `UPDATE guard_state SET phase='claimed' WHERE singleton=1 AND phase='ready' AND owned=1
        AND policy=? AND modified_at=? AND record_digest=? AND previous_policy=?
        AND EXISTS (SELECT 1 FROM guard_incidents WHERE open=1)
        AND NOT EXISTS (SELECT 1 FROM guard_incidents WHERE open=1 AND
          (policy<>? OR record_modified_at<>? OR confirmation NOT IN ('operator_confirmed_delivery_disruption','confirmed_sender_auth_loss')
           OR confirmed_at<? OR confirmed_at>?))`,
        record.policy,
        record.modifiedAt,
        hash,
        state.previous_policy,
        record.policy,
        record.modifiedAt,
        Math.max(record.modifiedAt, now - 60 * 60 * 1000),
        now
      );
      if (!claimed) return outcome("blocked", policy);
      return await apply(db, now, record, hash, state.previous_policy, change, true);
    }
    const date = new Date(now),
      next = policies[policies.indexOf(policy) + 1];
    if (!next || date.getUTCDay() !== 1 || date.getUTCHours() !== 15) return outcome("idle", policy);
    const weeks = completedUtcWeeks(date);
    if (!weeks || weeks[0][0] <= record.modifiedAt) return outcome("blocked", policy);
    const result = await review();
    if (!result || result.status !== "review" || result.cleanWeeks !== 2) return outcome("blocked", policy);
    // Require exactly one well-formed private receipt for each kind and week.
    // Recheck evidence and incident absence in the same atomic claim statement.
    const receipts = (
      await db
        .prepare(
          `SELECT week_start,kind,verified_at FROM guard_receipts
      WHERE policy=? AND record_modified_at=? AND week_start IN (?,?)`
        )
        .bind(policy, record.modifiedAt, weeks[0][0], weeks[1][0])
        .all()
    ).results;
    if (
      !Array.isArray(receipts) ||
      receipts.length !== 6 ||
      weeks.some(([start, end]) =>
        kinds.some(
          (kind) =>
            receipts.filter(
              (row) =>
                row.week_start === start &&
                row.kind === kind &&
                integer(row.verified_at) &&
                row.verified_at >= start &&
                row.verified_at < end
            ).length !== 1
        )
      )
    )
      return outcome("blocked", policy);
    const claimed = await update(
      db,
      `UPDATE guard_state SET phase='claimed' WHERE singleton=1 AND phase='ready'
      AND policy=? AND modified_at=? AND record_digest=?
      AND NOT EXISTS (SELECT 1 FROM guard_incidents WHERE open=1)
      AND (SELECT count(*) FROM guard_receipts WHERE policy=? AND record_modified_at=? AND week_start IN (?,?))=6
      AND (SELECT count(DISTINCT week_start || ':' || kind) FROM guard_receipts WHERE policy=? AND record_modified_at=?
        AND week_start IN (?,?) AND kind IN ('verification','receipt','owner') AND verified_at>=week_start AND verified_at<week_start+?)=6`,
      policy,
      record.modifiedAt,
      hash,
      policy,
      record.modifiedAt,
      weeks[0][0],
      weeks[1][0],
      policy,
      record.modifiedAt,
      weeks[0][0],
      weeks[1][0],
      WEEK
    );
    if (!claimed) return outcome("blocked", policy);
    return await apply(db, now, record, hash, next, change, false);
  } catch {
    return outcome("error", policy);
  }
}
async function apply(db, now, record, hash, next, change, rollback) {
  // A claim serializes the before-image with the corresponding update. A
  // missing image from the older guard retains the policy-only restore path.
  let restore;
  if (rollback) {
    const image = await db.prepare("SELECT before_content FROM guard_before WHERE singleton=1").first();
    restore = image?.before_content;
  } else if (
    !(await update(db, "INSERT OR REPLACE INTO guard_before(singleton,before_content) VALUES(1,?)", record.content))
  ) {
    return outcome("locked", record.policy);
  }
  const after = await change(record, next, restore);
  const exactRestore =
    rollback &&
    restore &&
    after?.content === restore &&
    after.policy === next &&
    after.modifiedAt > record.modifiedAt &&
    after.reportingUri === record.reportingUri;
  if (!validRecord(after, now + 60000) || (!exactRestore && !onlyPolicyChanged(record, after, next)))
    return outcome("locked", record.policy);
  const written = await update(
    db,
    `UPDATE guard_state SET policy=?, modified_at=?, record_digest=?,
    previous_policy=?, owned=?, phase=? WHERE singleton=1 AND phase='claimed' AND policy=? AND modified_at=? AND record_digest=?`,
    after.policy,
    after.modifiedAt,
    await hashRecord(after),
    rollback ? null : record.policy,
    rollback ? 0 : 1,
    rollback ? "locked" : "ready",
    record.policy,
    record.modifiedAt,
    hash
  );
  return written ? outcome(rollback ? "rolled_back" : "promoted", after.policy) : outcome("locked", record.policy);
}
