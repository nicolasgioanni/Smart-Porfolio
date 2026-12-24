type Endpoint = "contact" | "verify";
export type ContactStage =
  | "request"
  | "payload"
  | "ticket"
  | "email_proof"
  | "dns"
  | "reservation"
  | "delivery"
  | "turnstile"
  | "email_operation"
  | "email_code_send"
  | "email_code_verify";
type DurationBucket = "lt_100ms" | "lt_1s" | "lt_5s" | "gte_5s";

function durationBucket(milliseconds: number): DurationBucket {
  if (milliseconds < 100) return "lt_100ms";
  if (milliseconds < 1_000) return "lt_1s";
  if (milliseconds < 5_000) return "lt_5s";
  return "gte_5s";
}

// Only fixed labels and buckets enter this record. Never pass request data or errors.
export async function withContactTelemetry(
  endpoint: Endpoint,
  operation: (stage: (name: ContactStage) => void) => Promise<Response>
): Promise<Response> {
  const started = Date.now();
  let stageStarted = started;
  let currentStage: ContactStage = "request";
  const stages: Partial<Record<ContactStage, DurationBucket>> = {};
  let outcome: "success" | "client_error" | "method_not_allowed" | "rate_limited" | "server_error" | "exception" = "exception";
  const markStage = (name: ContactStage) => {
    const now = Date.now();
    stages[currentStage] = durationBucket(now - stageStarted);
    currentStage = name;
    stageStarted = now;
  };
  try {
    const response = await operation(markStage);
    outcome =
      response.status === 405
        ? "method_not_allowed"
        : response.status === 429
          ? "rate_limited"
          : response.status < 400
            ? "success"
            : response.status < 500
              ? "client_error"
              : "server_error";
    return response;
  } finally {
    try {
      const now = Date.now();
      stages[currentStage] = durationBucket(now - stageStarted);
      console.log({
        event: "contact_request_complete",
        endpoint,
        outcome,
        stage: currentStage,
        duration: durationBucket(now - started),
        stages
      });
    } catch {
      // Observability must never change the endpoint result or mask an exception.
    }
  }
}
