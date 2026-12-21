import { afterEach, describe, expect, it, vi } from "vitest";
import { readContactApiResult, requestContactApi, retryAfterSeconds } from "@/features/contact/components/contactRequest";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("contact request transport", () => {
  it("returns promptly when a stalled body and its cancellation never settle", async () => {
    const controller = new AbortController();
    const cancel = vi.fn(() => new Promise<void>(() => undefined));
    const response = new Response(new ReadableStream({ cancel }));
    const result = readContactApiResult(response, controller.signal);
    controller.abort();
    await expect(result).resolves.toBeNull();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("handles rejected cancellation and a rejected read after an earlier abort", async () => {
    const controller = new AbortController();
    controller.abort();
    const cancel = vi.fn().mockRejectedValue(new Error("stream already closed"));
    const read = vi.fn().mockRejectedValue(new Error("read aborted"));
    const response = { headers: new Headers(), body: { getReader: () => ({ read, cancel }) } } as unknown as Response;
    await expect(readContactApiResult(response, controller.signal)).resolves.toBeNull();
    await Promise.resolve();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("rejects malformed and oversized API responses before the form consumes them", async () => {
    const signal = new AbortController().signal;
    await expect(readContactApiResult(new Response("not json"), signal)).resolves.toBeNull();
    await expect(
      readContactApiResult(new Response("{}", { headers: { "Content-Length": "16385" } }), signal)
    ).resolves.toBeNull();
  });

  it.each(["", "<html>rate limited</html>", "{invalid", '{"ok":true}', '{"error":"other"}'])(
    "normalizes a 429 without trusting its body: %s", async (body) => {
      vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => new Response(body, { status: 429, headers: { "Retry-After": "60" } })));
      for (const path of ["/api/contact/verify", "/api/contact"] as const) {
        const reply = await requestContactApi(path, "{}", { current: undefined }, 1000);
        expect(reply.result).toEqual({ error: "rate_limited" });
        expect(reply.response?.headers.get("Retry-After")).toBe("60");
      }
    }
  );

  it("bounds retry guidance from untrusted headers", () => {
    expect(retryAfterSeconds("60")).toBe(60);
    expect(retryAfterSeconds("99999999999999999999")).toBe(86400);
    expect(retryAfterSeconds("1.5")).toBeNull();
    expect(retryAfterSeconds("invalid")).toBeNull();
    expect(retryAfterSeconds(null)).toBeNull();
  });

  it("accepts bounded HTTP dates and rejects past or invalid dates", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-12T12:00:00Z"));
    expect(retryAfterSeconds("Sat, 12 Sep 2026 12:00:10 GMT")).toBe(10);
    expect(retryAfterSeconds("Sat, 12 Sep 2026 11:59:59 GMT")).toBeNull();
    expect(retryAfterSeconds("Sat, 12 Sep 2026 99:00:00 GMT")).toBeNull();
    expect(retryAfterSeconds("Sun, 20 Sep 2026 12:00:00 GMT")).toBe(86400);
    expect(retryAfterSeconds("2026-09-12T12:00:10Z")).toBeNull();
  });

  it("aborts a superseded request and posts bounded same-origin JSON", async () => {
    const previous = new AbortController();
    const controllerRef: { current: AbortController | undefined } = { current: previous };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true })));
    vi.stubGlobal("fetch", fetchMock);

    await expect(requestContactApi("/api/contact/verify", '{"token":"safe"}', controllerRef, 30_000)).resolves.toMatchObject({
      result: { ok: true }
    });

    expect(previous.signal.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/contact/verify",
      expect.objectContaining({
        body: '{"token":"safe"}',
        credentials: "same-origin",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        method: "POST"
      })
    );
    expect(controllerRef.current).toBeUndefined();
  });
});
