import type { ContactRateLimitDatabase, ContactRateLimitPreparedStatement, ContactRateLimitResult } from "./contracts";
import { createDeadline, startWithinDeadlines, type Deadline } from "./transport";
import { isPlainObject } from "./values";

export function row(
  result: ContactRateLimitResult<Record<string, unknown>> | undefined
): Record<string, unknown> | undefined {
  if (!result?.success || !Array.isArray(result.results) || result.results.length !== 1) return undefined;
  return isPlainObject(result.results[0]) ? result.results[0] : undefined;
}
export async function bounded<T>(work: () => Promise<T>, operationDeadline?: Deadline): Promise<T | undefined> {
  const remaining = operationDeadline?.remainingMs() ?? 3000;
  if (remaining < 1) return undefined;
  const deadline = createDeadline(Math.min(3000, remaining));
  try {
    return await startWithinDeadlines(work, deadline, operationDeadline);
  } catch {
    return undefined;
  } finally {
    deadline.clear();
  }
}

const CODE_LIFETIME = 600;
export const PROOF_LIFETIME = 7200;
const MAX_ATTEMPTS = 5;
const DAY = 86400;
const HOUR = 3600;
const EMAIL_LIMIT = 5;
const IP_LIMIT = 10;
const GLOBAL_LIMIT = 100;
const COOLDOWN = 60;

export function createCodeReservationStatements(
  db: ContactRateLimitDatabase,
  submissionId: string,
  eventId: string,
  emailHash: string,
  ipHash: string,
  codeHash: string,
  now: number
): ContactRateLimitPreparedStatement[] {
  return [
    db.prepare("DELETE FROM contact_email_code_events WHERE expires_at <= ?").bind(now),
    db.prepare("DELETE FROM contact_email_challenges WHERE expires_at <= ? AND COALESCE(proof_expires_at, 0) <= ?").bind(now, now),
    db.prepare(`INSERT INTO contact_email_code_events (event_id, email_hash, ip_hash, sent_at, expires_at)
        SELECT ?1, ?2, ?3, ?4, ?4 + ${DAY}
        WHERE NOT EXISTS (SELECT 1 FROM contact_email_code_events WHERE email_hash = ?2 AND sent_at > ?4 - ${COOLDOWN})
          AND (SELECT COUNT(*) FROM contact_email_code_events WHERE email_hash = ?2 AND expires_at > ?4) < ${EMAIL_LIMIT}
          AND (SELECT COUNT(*) FROM contact_email_code_events WHERE ip_hash = ?3 AND sent_at > ?4 - ${HOUR}) < ${IP_LIMIT}
          AND (SELECT COUNT(*) FROM contact_email_code_events WHERE expires_at > ?4) < ${GLOBAL_LIMIT}`).bind(eventId, emailHash, ipHash, now),
    db.prepare(`INSERT INTO contact_email_challenges (submission_id, email_hash, code_hash, proof_hash, attempts, expires_at, proof_expires_at)
        SELECT ?1, ?2, ?3, NULL, 0, ?4 + ${CODE_LIFETIME}, NULL WHERE EXISTS (SELECT 1 FROM contact_email_code_events WHERE event_id = ?5)
        ON CONFLICT(submission_id) DO UPDATE SET email_hash=excluded.email_hash, code_hash=excluded.code_hash, proof_hash=NULL, attempts=0, expires_at=excluded.expires_at, proof_expires_at=NULL`).bind(submissionId, emailHash, codeHash, now, eventId),
    db.prepare(`SELECT EXISTS(SELECT 1 FROM contact_email_code_events WHERE event_id = ?1) AS admitted,
        MAX(COALESCE((SELECT MAX(sent_at) + ${COOLDOWN} FROM contact_email_code_events WHERE email_hash = ?2 AND sent_at > ?4 - ${COOLDOWN}), ?4),
        COALESCE((SELECT expires_at FROM contact_email_code_events WHERE email_hash = ?2 AND expires_at > ?4 ORDER BY expires_at DESC LIMIT 1 OFFSET ${EMAIL_LIMIT - 1}), ?4),
        COALESCE((SELECT sent_at + ${HOUR} FROM contact_email_code_events WHERE ip_hash = ?3 AND sent_at > ?4 - ${HOUR} ORDER BY sent_at DESC LIMIT 1 OFFSET ${IP_LIMIT - 1}), ?4),
        COALESCE((SELECT expires_at FROM contact_email_code_events WHERE expires_at > ?4 ORDER BY expires_at DESC LIMIT 1 OFFSET ${GLOBAL_LIMIT - 1}), ?4)) AS release_at`).bind(eventId, emailHash, ipHash, now)
  ];
}

export function createConfirmationStatements(
  db: ContactRateLimitDatabase,
  submissionId: string,
  emailHash: string,
  codeHash: string,
  proofHash: string,
  now: number
): ContactRateLimitPreparedStatement[] {
  return [
    db.prepare(`UPDATE contact_email_challenges SET attempts = attempts + 1,
        code_hash = CASE WHEN code_hash = ?3 THEN NULL ELSE code_hash END,
        proof_hash = CASE WHEN code_hash = ?3 THEN ?4 ELSE NULL END,
        proof_expires_at = CASE WHEN code_hash = ?3 THEN ?5 + ${PROOF_LIFETIME} ELSE NULL END
        WHERE submission_id = ?1 AND email_hash = ?2 AND proof_hash IS NULL AND attempts < ${MAX_ATTEMPTS} AND expires_at > ?5`).bind(submissionId, emailHash, codeHash, proofHash, now),
    db.prepare("SELECT proof_hash FROM contact_email_challenges WHERE submission_id = ? AND email_hash = ? AND proof_expires_at > ?").bind(submissionId, emailHash, now)
  ];
}
