export type ContactApiResult = { error?: string; ok?: boolean };

type AbortControllerRef = { current: AbortController | undefined };

const maxContactApiResponseBytes = 16_384;

async function awaitWithAbort<T>(operation: Promise<T>, signal: AbortSignal): Promise<T | undefined> {
  if (signal.aborted) {
    void operation.catch(() => undefined);
    return undefined;
  }
  return new Promise((resolve) => {
    const onAbort = () => resolve(undefined);
    signal.addEventListener("abort", onAbort, { once: true });
    void operation.then(
      (value) => resolve(value),
      () => resolve(undefined)
    ).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

export async function readContactApiResult(response: Response, signal: AbortSignal): Promise<ContactApiResult | null> {
  const contentLength = response.headers.get("Content-Length");
  if (contentLength) {
    const length = Number(contentLength);
    if (!Number.isSafeInteger(length) || length < 0 || length > maxContactApiResponseBytes) return null;
  }
  if (!response.body) return null;

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  let completed = false;
  try {
    while (true) {
      const chunk = await awaitWithAbort(reader.read(), signal);
      if (!chunk) return null;
      if (chunk.done) {
        completed = true;
        break;
      }
      length += chunk.value.byteLength;
      if (length > maxContactApiResponseBytes) return null;
      chunks.push(chunk.value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const result = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
    return result && typeof result === "object" ? (result as ContactApiResult) : null;
  } catch {
    return null;
  } finally {
    try {
      if (!completed) void reader.cancel().catch(() => undefined);
    } catch {
      // The browser may already have closed the bounded response stream.
    }
  }
}

export async function requestContactApi(
  path: "/api/contact/verify" | "/api/contact",
  body: string,
  controllerRef: AbortControllerRef,
  timeoutMs: number
): Promise<{ response?: Response; result: ContactApiResult | null }> {
  controllerRef.current?.abort();
  const controller = new AbortController();
  controllerRef.current = controller;
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(path, {
      method: "POST",
      credentials: "same-origin",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body,
      signal: controller.signal
    });
    // Edge rate limits may return HTML or no body; the status is authoritative.
    if (response.status === 429) {
      void response.body?.cancel().catch(() => undefined);
      return { response, result: { error: "rate_limited" } };
    }
    return { response, result: await readContactApiResult(response, controller.signal) };
  } catch {
    return { result: null };
  } finally {
    window.clearTimeout(timeout);
    if (controllerRef.current === controller) controllerRef.current = undefined;
  }
}

// Ignore unreasonable or malformed values supplied by intermediaries.
export function retryAfterSeconds(value: string | null): number | null {
  if (!value || !value.trim()) return null;
  const trimmed = value.trim();
  const httpDate = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/;
  const seconds = /^\d+$/.test(trimmed) ? Number(trimmed) : httpDate.test(trimmed) ? (Date.parse(trimmed) - Date.now()) / 1000 : NaN;
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 86400) : null;
}
