import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequest as contact } from "../../api/contact";
import { onRequest as verify } from "../../api/contact/verify";
import { withContactTelemetry } from "./telemetry";

afterEach(() => vi.restoreAllMocks());

describe("contact completion telemetry", () => {
  it.each([
    ["contact", contact],
    ["verify", verify]
  ] as const)("records a bounded early rejection for %s without request data", async (endpoint, handler) => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const response = await handler({
      request: new Request("https://example.com/api/contact?secret=private", { headers: { "X-Private": "person@example.com" } }),
      env: {}
    });
    expect(response.status).toBe(405);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith({
      event: "contact_request_complete",
      endpoint,
      outcome: "method_not_allowed",
      stage: "request",
      duration: expect.any(String),
      stages: { request: expect.any(String) }
    });
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/private|person@example|secret/);
  });

  it.each([
    [429, "rate_limited"],
    [400, "client_error"]
  ] as const)("classifies HTTP %s as %s", async (status, outcome) => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const response = await withContactTelemetry("contact", async () => new Response(null, { status }));
    expect(response.status).toBe(status);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]?.[0]).toMatchObject({ endpoint: "contact", outcome });
  });

  it("records a successful verification without token or provider data", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const submissionId = "4e57585c-9638-4c1e-8f2f-7bd4c5a7c6e9";
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ success: true, hostname: "example.com", action: "portfolio_contact", cdata: submissionId })
        )
    );
    try {
      const response = await verify({
        request: new Request("https://example.com/api/contact/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: "https://example.com" },
          body: JSON.stringify({ submissionId, turnstileToken: "private-token" })
        }),
        env: {
          CONTACT_ALLOWED_ORIGINS: "https://example.com",
          TURNSTILE_ALLOWED_HOSTNAMES: "example.com",
          TURNSTILE_SECRET_KEY: "private-secret"
        }
      });
      expect(response.status).toBe(200);
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0]?.[0]).toMatchObject({
        endpoint: "verify",
        outcome: "success",
        stage: "ticket",
        stages: { turnstile: expect.any(String) }
      });
      expect(JSON.stringify(log.mock.calls)).not.toMatch(/private|example|4e57585c/);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("records fixed stages and never logs thrown errors", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await expect(
      withContactTelemetry("verify", async (stage) => {
        stage("turnstile");
        throw new Error("private-provider-error person@example.com");
      })
    ).rejects.toThrow("private-provider-error");
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]?.[0]).toMatchObject({
      endpoint: "verify",
      outcome: "exception",
      stage: "turnstile",
      stages: { request: expect.any(String), turnstile: expect.any(String) }
    });
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/private|person@example/);
  });

  it("does not change a response or mask an exception when logging fails", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {
      throw new Error("logger failed");
    });
    const response = await withContactTelemetry("contact", async () => new Response(null, { status: 503 }));
    expect(response.status).toBe(503);
    const original = new Error("original");
    await expect(
      withContactTelemetry("verify", async () => {
        throw original;
      })
    ).rejects.toBe(original);
  });
});
