import { hashRecord } from "./identity.mjs";
import { txt, dkim } from "../../scripts/observability/dns.mjs";
import { getJson } from "../../scripts/observability/http.mjs";

const resolvers = ["https://cloudflare-dns.com/dns-query", "https://dns.google/resolve"];
const names = ["resend._domainkey.mail.nicolasmgioanni.dev", "send.mail.nicolasmgioanni.dev"];
const TEN_MINUTES = 10 * 60 * 1000;
const FORTY_MINUTES = 40 * 60 * 1000;
const domain = (value) => (typeof value === "string" ? value.toLowerCase().replace(/\.$/, "") : "");

function classify(result, name, index) {
  if (
    !result ||
    result.TC === true ||
    ![0, 3].includes(result.Status) ||
    !Array.isArray(result.Question) ||
    result.Question.length !== 1 ||
    domain(result.Question[0]?.name) !== name ||
    result.Question[0]?.type !== 16 ||
    (result.Answer !== undefined && !Array.isArray(result.Answer))
  )
    return null;
  const answers = result.Answer ?? [];
  if (answers.length > 20 || answers.some((answer) => domain(answer?.name) !== name || answer?.type !== 16))
    return null;
  if (!answers.length) {
    if (
      !Array.isArray(result.Authority) ||
      !result.Authority.some((item) => {
        const owner = domain(item?.name);
        return (
          item?.type === 6 &&
          owner &&
          (name === owner || name.endsWith(`.${owner}`)) &&
          typeof item.data === "string" &&
          /^\S+\s+\S+\s+\d+\s+\d+\s+\d+\s+\d+\s+\d+\s*$/.test(item.data)
        );
      })
    )
      return null;
    return { kind: "absent", status: result.Status };
  }
  if (result.Status !== 0 || answers.length !== 1) return null;
  const value = txt(answers[0].data);
  if (!value) return null;
  if (index === 0) {
    if (!dkim([value])) return null;
  } else if (!/^v=spf1\s+include:amazonses\.com\s+~all$/i.test(value)) return null;
  return { kind: "present", value };
}

async function lookup(resolver, name, index, fetcher) {
  const url = new URL(resolver);
  url.search = new URLSearchParams({ name, type: "16" });
  const result = await getJson({
    url: url.href,
    fetcher,
    headers: { Accept: "application/dns-json" },
    redirect: "manual",
    maxBytes: 64 * 1024,
    timeout: 5000,
    contentType: /^application\/(?:dns-)?json\b/i,
    acceptResponse: (response) => response.status === 200
  });
  return classify(result, name, index);
}

// Unknown or single-record loss never confirms an incident. Both DNS records must
// be absent in two independent samples, at least ten and at most forty minutes apart.
export async function sampleSenderAuth({ db, now, record, fetcher = fetch } = {}) {
  if (
    !db ||
    !Number.isSafeInteger(now) ||
    now <= 0 ||
    !["none", "quarantine", "reject"].includes(record?.policy) ||
    !Number.isSafeInteger(record.modifiedAt) ||
    record.modifiedAt <= 0 ||
    record.modifiedAt > now ||
    typeof record.content !== "string" ||
    record.content.length > 2048 ||
    typeof record.reportingUri !== "string"
  ) {
    try {
      await db?.prepare("DELETE FROM guard_sender_samples").run();
    } catch {
      /* unavailable */
    }
    return "unknown";
  }
  try {
    const hash = await hashRecord(record);
    const responses = await Promise.all(
      names.flatMap((name, index) =>
        resolvers.map((resolver) => lookup(resolver, name, index, fetcher).catch(() => null))
      )
    );
    const agreed = [0, 2].map((i) => {
      const a = responses[i],
        b = responses[i + 1];
      return a &&
        b &&
        a.kind === b.kind &&
        (a.kind !== "present" || a.value === b.value) &&
        (a.kind !== "absent" || a.status === b.status)
        ? a.kind
        : "unknown";
    });
    const status = agreed.includes("unknown")
      ? "unknown"
      : agreed.every((value) => value === "present")
        ? "healthy"
        : "suspect";
    if (!agreed.every((value) => value === "absent") || record.policy === "none") {
      await db
        .prepare("DELETE FROM guard_sender_samples WHERE policy=? AND modified_at=? AND record_digest=?")
        .bind(record.policy, record.modifiedAt, hash)
        .run();
      return status;
    }
    const sampled = await db
      .prepare(
        `INSERT INTO guard_sender_samples (singleton,policy,modified_at,record_digest,first_at,last_at,confirmed_at)
      SELECT 1,?,?,?, ?,?,NULL WHERE EXISTS (SELECT 1 FROM guard_state WHERE singleton=1 AND phase='ready' AND owned=1
        AND policy=? AND modified_at=? AND record_digest=?)
      ON CONFLICT(singleton) DO UPDATE SET
        policy=excluded.policy, modified_at=excluded.modified_at, record_digest=excluded.record_digest,
        first_at=CASE WHEN guard_sender_samples.policy<>excluded.policy OR guard_sender_samples.modified_at<>excluded.modified_at
          OR guard_sender_samples.record_digest<>excluded.record_digest OR excluded.last_at-guard_sender_samples.first_at>? THEN excluded.first_at ELSE guard_sender_samples.first_at END,
        confirmed_at=CASE WHEN guard_sender_samples.policy=excluded.policy AND guard_sender_samples.modified_at=excluded.modified_at
          AND guard_sender_samples.record_digest=excluded.record_digest AND excluded.last_at-guard_sender_samples.first_at BETWEEN ? AND ?
          THEN excluded.last_at ELSE NULL END,
        last_at=excluded.last_at WHERE excluded.last_at>guard_sender_samples.last_at`
      )
      .bind(
        record.policy,
        record.modifiedAt,
        hash,
        now,
        now,
        record.policy,
        record.modifiedAt,
        hash,
        FORTY_MINUTES,
        TEN_MINUTES,
        FORTY_MINUTES
      )
      .run();
    if (sampled?.meta?.changes !== 1) return "unknown";
    const id = `sender-auth-loss:${record.policy}:${record.modifiedAt}`;
    await db
      .prepare(
        `INSERT OR IGNORE INTO guard_incidents (id,policy,record_modified_at,confirmed_at,confirmation,open)
      SELECT ?,?,?,?,'confirmed_sender_auth_loss',1 WHERE EXISTS (SELECT 1 FROM guard_sender_samples s JOIN guard_state g ON g.singleton=s.singleton
        WHERE s.singleton=1 AND s.policy=? AND s.modified_at=? AND s.record_digest=? AND s.confirmed_at=?
        AND g.phase='ready' AND g.owned=1 AND g.policy=s.policy AND g.modified_at=s.modified_at AND g.record_digest=s.record_digest)`
      )
      .bind(id, record.policy, record.modifiedAt, now, record.policy, record.modifiedAt, hash, now)
      .run();
    const incident = await db
      .prepare(
        `SELECT id FROM guard_incidents WHERE id=? AND open=1 AND policy=? AND record_modified_at=?
      AND confirmation='confirmed_sender_auth_loss' AND confirmed_at BETWEEN ? AND ?
      AND EXISTS (SELECT 1 FROM guard_state WHERE singleton=1 AND phase='ready' AND owned=1 AND policy=? AND modified_at=? AND record_digest=?)`
      )
      .bind(
        id,
        record.policy,
        record.modifiedAt,
        Math.max(record.modifiedAt, now - 60 * 60 * 1000),
        now,
        record.policy,
        record.modifiedAt,
        hash
      )
      .first();
    return incident ? "incident" : "suspect";
  } catch {
    try {
      await db.prepare("DELETE FROM guard_sender_samples").run();
    } catch {
      /* unavailable */
    }
    return "unknown";
  }
}
