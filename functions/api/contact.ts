import { hasValidEmailProof, serializeClearedEmailProofCookie } from "../_shared/contact/emailVerification";
import {
  hasRequiredDeliveryConfiguration,
  hasValidContactTicket,
  jsonResponse,
  parseContactPayload,
  readContactApiRequest,
  reserveContactSubmission,
  sendContactEmails,
  serializeClearedContactTicketCookie,
  validateEmailDomain,
  type ContactEnv
} from "../_shared/contact";
import { withContactTelemetry, type ContactStage } from "../_shared/contact/telemetry";
import { createDeadline } from "../_shared/contact/transport";

const CONTACT_OPERATION_TIMEOUT_MS = 40_000;

interface PagesContext<Env> {
  request: Request;
  env: Env;
}

export async function onRequest(context: PagesContext<ContactEnv>): Promise<Response> {
  return withContactTelemetry("contact", (stage) => handleRequest(context, stage));
}

async function handleRequest(context: PagesContext<ContactEnv>, stage: (name: ContactStage) => void): Promise<Response> {
  const { request, env } = context;
  const operationDeadline = createDeadline(CONTACT_OPERATION_TIMEOUT_MS);
  try {
    const parsedRequest = await readContactApiRequest(
      request,
      env,
      () => hasRequiredDeliveryConfiguration(env),
      operationDeadline
    );
    if (parsedRequest.kind === "rejected") return parsedRequest.response;

    stage("payload");
    const parsed = parseContactPayload(parsedRequest.body);
    if (parsed.kind === "spam") return jsonResponse(200, { ok: true });
    if (parsed.kind === "expired") return jsonResponse(409, { ok: false, error: "request_expired" });
    if (parsed.kind === "invalid") return jsonResponse(400, { ok: false, error: "invalid_request" });

    stage("ticket");
    const ticketIsValid = await hasValidContactTicket(request, parsed.payload.submissionId, env, Date.now(), operationDeadline);
    if (operationDeadline.isExpired()) return jsonResponse(503, { ok: false, error: "service_unavailable" });
    if (!ticketIsValid) return jsonResponse(401, { ok: false, error: "verification_required" });

    stage("email_proof");
    const emailProofIsValid = await hasValidEmailProof(request, parsed.payload.submissionId, parsed.payload.email, env, operationDeadline);
    if (operationDeadline.isExpired() || emailProofIsValid === "unavailable") return jsonResponse(503, { ok: false, error: "service_unavailable" });
    if (emailProofIsValid === "invalid") return jsonResponse(401, { ok: false, error: "email_verification_required" });

    stage("dns");
    const domainValidation = await validateEmailDomain(parsed.payload.email, operationDeadline);
    if (domainValidation.kind === "invalid") return jsonResponse(422, { ok: false, error: "invalid_email" });
    if (domainValidation.kind === "unavailable") return jsonResponse(503, { ok: false, error: "email_validation_unavailable" });

    stage("reservation");
    const reservation = await reserveContactSubmission(parsed.payload, env, request.headers.get("CF-Connecting-IP") ?? undefined, Date.now(), operationDeadline);
    if (reservation.kind === "unavailable") return jsonResponse(503, { ok: false, error: "service_unavailable" });
    if (reservation.kind === "mismatch") return jsonResponse(400, { ok: false, error: "invalid_request" });
    if (reservation.kind === "retry-unavailable") return jsonResponse(502, { ok: false, error: "delivery_failed" });
    if (reservation.kind === "rate-limited") {
      return jsonResponse(429, { ok: false, error: "rate_limited" }, { "Retry-After": String(reservation.retryAfterSeconds) });
    }

    stage("delivery");
    const delivery = await sendContactEmails(
      parsed.payload,
      env,
      reservation.reservedAt,
      reservation.renderVersion,
      operationDeadline
    );
    if (delivery.kind !== "accepted") return jsonResponse(502, { ok: false, error: "delivery_failed" });
    const headers = new Headers();
    headers.append("Set-Cookie", serializeClearedContactTicketCookie());
    headers.append("Set-Cookie", serializeClearedEmailProofCookie());
    return jsonResponse(200, { ok: true }, headers);
  } finally {
    operationDeadline.clear();
  }
}
