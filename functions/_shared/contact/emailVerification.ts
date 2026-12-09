import { isValidEmail } from "../../../src/lib/contact/validation";
import type { ContactEnv } from "./contracts";
import { digest, mailbox, normalizedEmail, randomCode, randomProof } from "./emailVerificationCrypto";
import { bounded, createCodeReservationStatements, createConfirmationStatements, PROOF_LIFETIME, row } from "./emailVerificationPersistence";
import { canonicalizeIp } from "./reservation";
import type { Deadline } from "./transport";
import { isPlainObject } from "./values";
import { createVerificationEmailMessage, sendResendEmail } from "./delivery";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const COOKIE = "__Host-portfolio_contact_email_proof";

export type EmailOperation =
  | { operation: "send_email_code"; submissionId: string; email: string }
  | { operation: "verify_email_code"; submissionId: string; email: string; code: string };

type SendResult =
  | { kind: "sent" }
  | { kind: "limited"; retryAfter: number }
  | { kind: "unavailable" }
  | { kind: "delivery-failed" };

export function parseEmailOperation(value: unknown): EmailOperation | undefined {
  if (!isPlainObject(value)) return undefined;
  const operation = value.operation;
  if (operation !== "send_email_code" && operation !== "verify_email_code") return undefined;
  const keys = operation === "send_email_code"
    ? ["operation", "submissionId", "email"]
    : ["operation", "submissionId", "email", "code"];
  if (Object.keys(value).length !== keys.length || Object.keys(value).some((key) => !keys.includes(key))) return undefined;
  if (typeof value.submissionId !== "string" || value.submissionId.length !== 36 || !UUID.test(value.submissionId) || typeof value.email !== "string") return undefined;
  const email = value.email.trim();
  if (!isValidEmail(email)) return undefined;
  if (operation === "verify_email_code") {
    if (typeof value.code !== "string" || value.code.length !== 8 || !/^[0-9]{8}$/.test(value.code)) return undefined;
    return { operation, submissionId: value.submissionId, email, code: value.code };
  }
  return { operation, submissionId: value.submissionId, email };
}

export async function sendEmailCode(
  payload: Extract<EmailOperation, { operation: "send_email_code" }>,
  env: ContactEnv,
  ip: string | undefined,
  operationDeadline?: Deadline
): Promise<SendResult> {
  try {
    const secret = env.TURNSTILE_SECRET_KEY?.trim();
    const db = env.CONTACT_RATE_LIMIT_DB;
    const canonicalIp = canonicalizeIp(ip);
    if (!secret || !db || !canonicalIp || !env.RESEND_API_KEY?.trim() || !env.CONTACT_FROM_EMAIL?.trim() || !env.CONTACT_REPLY_TO_EMAIL?.trim()) return { kind: "unavailable" };
    const code = randomCode();
    const eventId = crypto.randomUUID();
    const now = Math.floor(Date.now() / 1000);
    const hashes = await bounded(() => Promise.all([
      digest(secret, "email", normalizedEmail(payload.email)), digest(secret, "ip", canonicalIp),
      digest(secret, "code", `${payload.submissionId}\n${mailbox(payload.email)}\n${code}`)
    ]), operationDeadline);
    if (!hashes || operationDeadline?.isExpired()) return { kind: "unavailable" };
    const [emailHash, ipHash, codeHash] = hashes;
    const statements = createCodeReservationStatements(db, payload.submissionId, eventId, emailHash, ipHash, codeHash, now);
    const results = await bounded(() => db.batch<Record<string, unknown>>(statements), operationDeadline);
    if (!results || results.length !== statements.length || results.some((result) => !result.success) || operationDeadline?.isExpired()) return { kind: "unavailable" };
    const outcome = row(results[4]);
    if (!outcome || (outcome.admitted !== 0 && outcome.admitted !== 1)) return { kind: "unavailable" };
    if (outcome.admitted === 0) {
      if (typeof outcome.release_at !== "number" || !Number.isSafeInteger(outcome.release_at) || outcome.release_at <= now || outcome.release_at > now + 86400) return { kind: "unavailable" };
      return { kind: "limited", retryAfter: outcome.release_at - now };
    }
    const message = createVerificationEmailMessage(payload.email, code, env.CONTACT_FROM_EMAIL.trim(), env.CONTACT_REPLY_TO_EMAIL.trim());
    const result = await sendResendEmail(message, env.RESEND_API_KEY.trim(), `portfolio-contact/code/${eventId}`, operationDeadline);
    return result.kind === "accepted" ? { kind: "sent" } : { kind: "delivery-failed" };
  } catch {
    return { kind: "unavailable" };
  }
}

export async function verifyEmailCode(
  payload: Extract<EmailOperation, { operation: "verify_email_code" }>,
  env: ContactEnv,
  operationDeadline?: Deadline
): Promise<{ kind: "valid"; proof: string } | { kind: "invalid" } | { kind: "unavailable" }> {
  try {
    const secret = env.TURNSTILE_SECRET_KEY?.trim();
    const db = env.CONTACT_RATE_LIMIT_DB;
    if (!secret || !db) return { kind: "unavailable" };
    const proof = randomProof();
    const now = Math.floor(Date.now() / 1000);
    const email = normalizedEmail(payload.email);
    const binding = mailbox(payload.email);
    const hashes = await bounded(() => Promise.all([
      digest(secret, "email", email),
      digest(secret, "code", `${payload.submissionId}\n${binding}\n${payload.code}`),
      digest(secret, "proof", `${payload.submissionId}\n${binding}\n${proof}`)
    ]), operationDeadline);
    if (!hashes || operationDeadline?.isExpired()) return { kind: "unavailable" };
    const [emailHash, codeHash, proofHash] = hashes;
    const statements = createConfirmationStatements(db, payload.submissionId, emailHash, codeHash, proofHash, now);
    const results = await bounded(() => db.batch<Record<string, unknown>>(statements), operationDeadline);
    if (!results || results.length !== statements.length || results.some((result) => !result.success) || !Array.isArray(results[1].results) || results[1].results.length > 1 || operationDeadline?.isExpired()) return { kind: "unavailable" };
    return row(results[1])?.proof_hash === proofHash ? { kind: "valid", proof } : { kind: "invalid" };
  } catch {
    return { kind: "unavailable" };
  }
}

export async function hasValidEmailProof(
  request: Request,
  submissionId: string,
  email: string,
  env: ContactEnv,
  operationDeadline?: Deadline
): Promise<"valid" | "invalid" | "unavailable"> {
  try {
    const secret = env.TURNSTILE_SECRET_KEY?.trim();
    const db = env.CONTACT_RATE_LIMIT_DB;
    if (!secret || !db) return "unavailable";
    const cookies = (request.headers.get("Cookie") ?? "").split(";").map((part) => part.trim()).filter((part) => part.startsWith(`${COOKIE}=`));
    if (cookies.length !== 1) return "invalid";
    const proof = cookies[0].slice(COOKIE.length + 1);
    if (proof.length !== 43 || !/^[A-Za-z0-9_-]{43}$/.test(proof)) return "invalid";
    const hashes = await bounded(() => Promise.all([
      digest(secret, "email", normalizedEmail(email)),
      digest(secret, "proof", `${submissionId}\n${mailbox(email)}\n${proof}`)
    ]), operationDeadline);
    if (!hashes || operationDeadline?.isExpired()) return "unavailable";
    const [emailHash, proofHash] = hashes;
    const now = Math.floor(Date.now() / 1000);
    const results = await bounded(() => db.batch<Record<string, unknown>>([
      db.prepare("SELECT submission_id FROM contact_email_challenges WHERE submission_id = ? AND email_hash = ? AND proof_hash = ? AND proof_expires_at > ?")
        .bind(submissionId, emailHash, proofHash, now)
    ]), operationDeadline);
    if (!results || results.length !== 1 || !results[0].success || !Array.isArray(results[0].results) || results[0].results.length > 1 || operationDeadline?.isExpired()) return "unavailable";
    if (results[0].results.length === 0) return "invalid";
    return row(results[0])?.submission_id === submissionId ? "valid" : "unavailable";
  } catch {
    return "unavailable";
  }
}
export function serializeEmailProofCookie(proof: string): string {
  return `${COOKIE}=${proof}; Path=/; Max-Age=${PROOF_LIFETIME}; Secure; HttpOnly; SameSite=Strict`;
}

export function serializeClearedEmailProofCookie(): string {
  return `${COOKIE}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Strict`;
}
