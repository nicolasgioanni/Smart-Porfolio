// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { getJson } from "./http.mjs";

const options = {
  url: "https://provider.example/data",
  headers: { Accept: "application/json" },
  redirect: "error",
  maxBytes: 16,
  timeout: 5000,
  contentType: /^application\/json\b/i,
  acceptResponse: (response) => response.status === 200
};

describe("bounded JSON transport", () => {
  it("cancels a response that arrives after its deadline", async () => {
    vi.useFakeTimers();
    try {
      let resolveFetch;
      const cancel = vi.fn();
      const result = getJson({
        ...options,
        fetcher: () =>
          new Promise((resolve) => {
            resolveFetch = resolve;
          })
      });
      const rejection = expect(result).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(5000);
      await rejection;
      resolveFetch(new Response(new ReadableStream({ cancel }), { headers: { "content-type": "application/json" } }));
      await vi.waitFor(() => expect(cancel).toHaveBeenCalledOnce());
    } finally {
      vi.useRealTimers();
    }
  });

  it("aborts and cancels a stalled body at the same deadline", async () => {
    vi.useFakeTimers();
    try {
      const cancel = vi.fn();
      let signal;
      const result = getJson({
        ...options,
        fetcher: async (_, init) => {
          signal = init.signal;
          return new Response(new ReadableStream({ cancel }), { headers: { "content-type": "application/json" } });
        }
      });
      const rejection = expect(result).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(5000);
      await rejection;
      expect(signal.aborted).toBe(true);
      expect(cancel).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects oversized declared and streamed bodies", async () => {
    const fetcher = (body, length) => async () =>
      new Response(body, {
        headers: { "content-type": "application/json", ...(length ? { "content-length": length } : {}) }
      });
    await expect(getJson({ ...options, fetcher: fetcher("{}", "17") })).rejects.toThrow();
    await expect(getJson({ ...options, fetcher: fetcher(`"${"x".repeat(16)}"`) })).rejects.toThrow();
  });
});
