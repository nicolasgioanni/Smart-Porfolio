import { hasUnsafeControlCharacters } from "../../../src/lib/contact/validation";
import { parseHostnames } from "./config";
import { CONTACT_ACTION, type ContactEnv, type TurnstileVerificationPayload, type TurnstileVerificationResult } from "./contracts";
import { fetchWithJsonTimeout, type Deadline, type ReadJsonResponse } from "./transport";
import { isPlainObject } from "./values";

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TURNSTILE_TIMEOUT_MS = 5_000;
const TURNSTILE_MAX_ATTEMPTS = 2;
const TURNSTILE_MAX_RESPONSE_BYTES = 16_384;

interface TurnstileResponse {
  success: boolean;
  hostname?: unknown;
  action?: unknown;
  cdata?: unknown;
  "error-codes"?: unknown;
}

type TurnstileAttemptResult = TurnstileVerificationResult | { kind: "transient" };

export async function verifyTurnstile(
  payload: TurnstileVerificationPayload,
  request: Request,
  env: ContactEnv,
  operationDeadline?: Deadline
): Promise<TurnstileVerificationResult> {
  const secret = env.TURNSTILE_SECRET_KEY?.trim();
  const allowedHostnames = parseHostnames(env.TURNSTILE_ALLOWED_HOSTNAMES);
  if (!secret || allowedHostnames.length === 0) return { kind: "unavailable" };

  const requestHostname = new URL(request.url).hostname.toLowerCase();
  if (!allowedHostnames.includes(requestHostname)) return { kind: "rejected" };

  let operationId: string;
  try {
    operationId = crypto.randomUUID();
  } catch {
    return { kind: "unavailable" };
  }

  const verificationBody: Record<string, string> = {
    secret,
    response: payload.turnstileToken,
    idempotency_key: operationId
  };
  const remoteIp = request.headers.get("CF-Connecting-IP")?.trim();
  if (remoteIp && remoteIp.length <= 64 && !hasUnsafeControlCharacters(remoteIp)) {
    verificationBody.remoteip = remoteIp;
  }

  const requestInit: RequestInit = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(verificationBody)
  };

  for (let attempt = 0; attempt < TURNSTILE_MAX_ATTEMPTS; attempt += 1) {
    if (operationDeadline?.isExpired()) return { kind: "unavailable" };
    const result =
      (await fetchWithJsonTimeout(
        TURNSTILE_VERIFY_URL,
        requestInit,
        TURNSTILE_TIMEOUT_MS,
        TURNSTILE_MAX_RESPONSE_BYTES,
        (response, readJson) => classifyTurnstileAttempt(response, readJson, payload.submissionId, requestHostname),
        operationDeadline
      )) ?? { kind: "transient" as const };
    if (operationDeadline?.isExpired()) return { kind: "unavailable" };
    if (result.kind !== "transient") return result;
  }

  return { kind: "unavailable" };
}

async function classifyTurnstileAttempt(
  response: Response,
  readJson: ReadJsonResponse,
  submissionId: string,
  requestHostname: string
): Promise<TurnstileAttemptResult> {
  if (!response.ok) {
    return response.status === 408 || response.status === 429 || response.status >= 500
      ? { kind: "transient" }
      : { kind: "unavailable" };
  }

  let result: unknown;
  try {
    result = await readJson();
  } catch {
    return { kind: "transient" };
  }
  if (!isPlainObject(result) || typeof result.success !== "boolean") return { kind: "transient" };

  const turnstileResult = result as unknown as TurnstileResponse;
  if (turnstileResult.success === true) {
    return turnstileResult.action === CONTACT_ACTION &&
      typeof turnstileResult.hostname === "string" &&
      turnstileResult.hostname.toLowerCase() === requestHostname &&
      turnstileResult.cdata === submissionId
      ? { kind: "valid" }
      : { kind: "rejected" };
  }

  const errorCodes = turnstileResult["error-codes"];
  if (errorCodes !== undefined && (!Array.isArray(errorCodes) || errorCodes.some((code) => typeof code !== "string"))) {
    return { kind: "transient" };
  }

  const codes = errorCodes as string[] | undefined;
  if (codes?.includes("internal-error")) return { kind: "transient" };
  if (codes?.length && codes.every((code) => code === "invalid-input-response" || code === "timeout-or-duplicate")) {
    return { kind: "rejected" };
  }
  return { kind: "unavailable" };
}
