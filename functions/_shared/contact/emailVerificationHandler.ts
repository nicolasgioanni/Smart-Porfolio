import { hasRequiredEmailCodeDeliveryConfiguration, hasRequiredEmailVerificationConfiguration } from "./config";
import type { ContactEnv } from "./contracts";
import { validateEmailDomain } from "./dns";
import { parseEmailOperation, sendEmailCode, serializeEmailProofCookie, verifyEmailCode } from "./emailVerification";
import { canonicalizeIp } from "./reservation";
import { jsonResponse } from "./request";
import { hasValidContactTicket } from "./ticket";
import type { ContactStage } from "./telemetry";
import type { Deadline } from "./transport";

export async function handleEmailVerificationOperation(
  body: unknown,
  request: Request,
  env: ContactEnv,
  deadline: Deadline,
  stage: (name: ContactStage) => void
): Promise<Response> {
  const payload = parseEmailOperation(body);
  if (!payload) return jsonResponse(400, { ok: false, error: "invalid_request" });
  const configured = payload.operation === "send_email_code"
    ? hasRequiredEmailCodeDeliveryConfiguration(env)
    : hasRequiredEmailVerificationConfiguration(env);
  if (!configured) return jsonResponse(503, { ok: false, error: "service_unavailable" });

  stage("ticket");
  const ticketIsValid = await hasValidContactTicket(request, payload.submissionId, env, Date.now(), deadline);
  if (deadline.isExpired()) return jsonResponse(503, { ok: false, error: "service_unavailable" });
  if (!ticketIsValid) return jsonResponse(401, { ok: false, error: "verification_required" });

  if (payload.operation === "send_email_code") {
    const ip = canonicalizeIp(request.headers.get("CF-Connecting-IP") ?? undefined);
    if (!ip) return jsonResponse(503, { ok: false, error: "service_unavailable" });
    stage("dns");
    const domain = await validateEmailDomain(payload.email, deadline);
    if (domain.kind === "invalid") return jsonResponse(422, { ok: false, error: "invalid_email" });
    if (domain.kind === "unavailable") return jsonResponse(503, { ok: false, error: "email_validation_unavailable" });
    stage("email_code_send");
    const result = await sendEmailCode(payload, env, ip, deadline);
    if (result.kind === "unavailable") return jsonResponse(503, { ok: false, error: "service_unavailable" });
    if (result.kind === "delivery-failed") return jsonResponse(502, { ok: false, error: "delivery_failed" });
    if (result.kind === "limited") return jsonResponse(429, { ok: false, error: "rate_limited" }, { "Retry-After": String(result.retryAfter) });
    return jsonResponse(200, { ok: true }, { "Retry-After": "60" });
  }

  stage("email_code_verify");
  const result = await verifyEmailCode(payload, env, deadline);
  if (result.kind === "unavailable") return jsonResponse(503, { ok: false, error: "service_unavailable" });
  if (result.kind === "invalid") return jsonResponse(400, { ok: false, error: "invalid_email_code" });
  return jsonResponse(200, { ok: true }, { "Set-Cookie": serializeEmailProofCookie(result.proof) });
}
