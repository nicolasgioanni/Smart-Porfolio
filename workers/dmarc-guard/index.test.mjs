// @vitest-environment node
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../scripts/observability/dns.mjs", () => ({ observeDns: vi.fn() }));
vi.mock("./history.mjs", () => ({ collectHistory: vi.fn() }));
vi.mock("./weekly.mjs", () => ({ publishWeekly: vi.fn(), weeklyDue: vi.fn() }));
import { collectHistory } from "./history.mjs";
import { publishWeekly, weeklyDue } from "./weekly.mjs";
vi.mock("./control.mjs", () => ({ runGuard: vi.fn() }));
vi.mock("./dns.mjs", () => ({ readRecord: vi.fn(), changePolicy: vi.fn() }));
vi.mock("./review.mjs", () => ({ reviewReports: vi.fn() }));
vi.mock("./evidence.mjs", () => ({ examine: vi.fn(), publishStatus: vi.fn() }));
import { examine } from "./evidence.mjs";
vi.mock("./sensor.mjs", () => ({ sampleSenderAuth: vi.fn() }));
import { observeDns } from "../../scripts/observability/dns.mjs";
import { runGuard } from "./control.mjs";
import { readRecord, changePolicy } from "./dns.mjs";
import { reviewReports } from "./review.mjs";
import { sampleSenderAuth } from "./sensor.mjs";
import worker, { runScheduled } from "./index.mjs";

const record = { policy: "none", modifiedAt: 1, content: "private-record", reportingUri: "private-uri" };
const env = {
  GUARD_ARMED: "true",
  GUARD_COLLECT: "true",
  GUARD_ROLLBACK_VERIFIED: "v2",
  GUARD_SENDERS_VERIFIED: "true",
  EVIDENCE_DB: {},

  GUARD_DB: { prepare: vi.fn() },
  CF_ZONE_ID: "private-zone",
  CF_RECORD_ID: "private-record-id",
  CF_DNS_TOKEN: "private-token",
  POSTMARK_DMARC_TOKEN: "private-postmark"
};
const now = 1800000000000;
const makeDb = () => ({
  prepare: () => ({
    bind() {
      return this;
    },
    async first() {
      return null;
    },
    async all() {
      return { results: [] };
    },
    async run() {
      return { meta: { changes: 1 } };
    }
  })
});
const fetcher = vi.fn(async () => new Response("{}"));
let logs;
beforeEach(() => {
  vi.resetAllMocks();
  logs = vi.spyOn(console, "log").mockImplementation(() => {});
  examine.mockResolvedValue({ eligible: true, fresh: true, failures: 0, history: { status: "review", cleanWeeks: 2 } });
  readRecord.mockResolvedValue(record);
  sampleSenderAuth.mockResolvedValue("healthy");
  runGuard.mockResolvedValue({ status: "idle", policy: "none" });
});

describe("scheduled DMARC guard", () => {
  it("routes the combined production timer by scheduled minute, independent of delivery time", async () => {
    const config = JSON.parse(readFileSync(new URL("./wrangler.jsonc", import.meta.url), "utf8"));
    const cron = "0,7,15,22,30,37,45,52 * * * *";
    expect(config.triggers.crons).toEqual([cron]);
    const scheduled = new Set(cron.split(" ")[0].split(",").map(Number));
    weeklyDue.mockResolvedValue(true);
    collectHistory.mockResolvedValue("complete");
    publishWeekly.mockResolvedValue("current");
    for (let offset = 0; offset < 1440; offset++) {
      const policy = offset % 15 === 0, collect = offset % 15 === 7;
      expect(scheduled.has(offset % 60)).toBe(policy || collect);
      const scheduledTime = Date.UTC(2026, 11, 24) + offset * 60000 + 31800;
      const tick = worker.scheduled({ cron, scheduledTime }, env);
      if (policy || collect) await tick;
      else await expect(tick).rejects.toThrow("Invalid guard schedule");
      expect(runGuard).toHaveBeenCalledTimes(Number(policy));
      expect(collectHistory).toHaveBeenCalledTimes(Number(collect));
      expect(publishWeekly).toHaveBeenCalledTimes(Number(collect));
      runGuard.mockClear();
      collectHistory.mockClear();
      publishWeekly.mockClear();
    }
    expect(changePolicy).not.toHaveBeenCalled();
    await expect(worker.scheduled({ cron }, env)).rejects.toThrow("Invalid guard schedule");
  });

  it.each(["complete", "throttled", "busy", "collecting"])("handles a %s sweep on the private reporting clock", async (status) => {
    weeklyDue.mockResolvedValue(true);
    collectHistory.mockResolvedValue(status);
    publishWeekly.mockResolvedValue("published");
    await runScheduled(env, { now, fetcher, cron: "7,22,37,52 * * * *" });
    expect(collectHistory).toHaveBeenCalledOnce();
    if (status === "complete") {
      expect(publishWeekly).toHaveBeenCalledWith({ db: expect.any(Object), record, now });
    } else expect(publishWeekly).not.toHaveBeenCalled();
    expect(runGuard).not.toHaveBeenCalled();
    expect(changePolicy).not.toHaveBeenCalled();
    expect(JSON.stringify(logs.mock.calls)).not.toMatch(/private/);
  });

  it("has no public handler and observes only public DNS while disarmed", async () => {
    observeDns.mockResolvedValue({
      findings: Array.from({ length: 6 }, () => ({ status: "pass" })),
      policy: "none",
      reportingUri: "private-uri"
    });
    await worker.scheduled({}, { ...env, GUARD_ARMED: "false", GUARD_COLLECT: "false" });
    expect(worker.fetch).toBeUndefined();
    expect(observeDns).toHaveBeenCalledOnce();
    expect(readRecord).not.toHaveBeenCalled();
    expect(sampleSenderAuth).not.toHaveBeenCalled();
    expect(runGuard).not.toHaveBeenCalled();
    expect(JSON.parse(logs.mock.calls[0][0])).toEqual({ disarmed: true, status: "pass", policy: "none", checks: 6 });
    expect(JSON.stringify(logs.mock.calls)).not.toMatch(/private/);
  });
  it("blocks review unless healthy and always runs guard on a sampler exception", async () => {
    for (const state of ["suspect", "unknown", "incident", "throw"]) {
      sampleSenderAuth.mockReset();
      if (state === "throw") sampleSenderAuth.mockRejectedValue(Error("private-token"));
      else sampleSenderAuth.mockResolvedValue(state);
      runGuard.mockImplementation(async ({ review }) => {
        expect(await review()).toEqual({ status: "unavailable", cleanWeeks: 0 });
        return { status: "blocked", policy: "none" };
      });
      await runScheduled(env, { now, fetcher });
    }
    expect(runGuard).toHaveBeenCalledTimes(4);
    expect(reviewReports).not.toHaveBeenCalled();
    expect(JSON.stringify(logs.mock.calls)).not.toMatch(/private/);
  });
  it("allows healthy review and passes exact private record only to bounded adapters", async () => {
    reviewReports.mockResolvedValue({ status: "review", cleanWeeks: 2 });
    runGuard.mockImplementation(async ({ review, change }) => {
      expect(await review()).toEqual({ status: "review", cleanWeeks: 2 });
      await change(record, "quarantine");
      return { status: "promoted", policy: "quarantine" };
    });
    await runScheduled(env, { now, fetcher });
    expect(reviewReports).toHaveBeenCalledWith(expect.objectContaining({ record, now, token: "private-postmark" }));
    expect(changePolicy).toHaveBeenCalledWith(env, record, "quarantine", expect.any(Function), undefined);
    expect(JSON.parse(logs.mock.calls[0][0])).toEqual({ status: "promoted", policy: "quarantine", sensor: "healthy" });
  });
  it("permits incident rollback even when sampling fails and Postmark is unavailable", async () => {
    sampleSenderAuth.mockRejectedValue(Error("private failure"));
    runGuard.mockImplementation(async ({ change }) => {
      await change({ ...record, policy: "quarantine" }, "none");
      return { status: "rolled_back", policy: "none" };
    });
    await runScheduled({ ...env, POSTMARK_DMARC_TOKEN: undefined }, { now, fetcher });
    expect(changePolicy).toHaveBeenCalledOnce();
    expect(reviewReports).not.toHaveBeenCalled();
    expect(JSON.parse(logs.mock.calls[0][0]).status).toBe("rolled_back");
  });
  it("bounds combined requests and stops excessive review before any change", async () => {
    const db = makeDb();
    readRecord.mockImplementation(async (_env, f) => {
      await f("https://example.test");
      return record;
    });
    sampleSenderAuth.mockImplementation(async ({ db, fetcher: f }) => {
      for (let i = 0; i < 4; i++) {
        await f("https://example.test");
        await db.prepare("sample").run();
      }
      return "healthy";
    });
    reviewReports.mockImplementation(async ({ fetcher: f }) => {
      try {
        for (let i = 0; i < 31; i++) await f("https://example.test");
      } catch {
        return { status: "unavailable", cleanWeeks: 0 };
      }
      return { status: "review", cleanWeeks: 2 };
    });
    runGuard.mockImplementation(async ({ db, review }) => {
      for (let i = 0; i < 3; i++) await db.prepare("state").run();
      expect(await review()).toEqual({ status: "unavailable", cleanWeeks: 0 });
      return { status: "blocked", policy: "none" };
    });
    await runScheduled({ ...env, GUARD_DB: db }, { now, fetcher });
    expect(fetcher).toHaveBeenCalledTimes(33);
    expect(changePolicy).not.toHaveBeenCalled();
  });
  it("retains enough budget to complete a fully bounded promotion", async () => {
    const db = makeDb();
    readRecord.mockImplementation(async (_env, f) => {
      await f("https://example.test");
      return record;
    });
    sampleSenderAuth.mockImplementation(async ({ db, fetcher: f }) => {
      for (let i = 0; i < 4; i++) await f("https://example.test");
      await db.prepare("sample").run();
      return "healthy";
    });
    reviewReports.mockImplementation(async ({ fetcher: f }) => {
      for (let i = 0; i < 30; i++) await f("https://example.test");
      return { status: "review", cleanWeeks: 2 };
    });
    changePolicy.mockImplementation(async (_env, _previous, _next, f) => {
      for (let i = 0; i < 3; i++) await f("https://example.test");
      return { ...record, policy: "quarantine" };
    });
    runGuard.mockImplementation(async ({ db, review, change }) => {
      for (let i = 0; i < 3; i++) await db.prepare("preflight").run();
      expect((await review()).status).toBe("review");
      for (let i = 0; i < 2; i++) await db.prepare("claim").run();
      await change(record, "quarantine");
      await db.prepare("finalize").run();
      return { status: "promoted", policy: "quarantine" };
    });
    await runScheduled({ ...env, GUARD_DB: db }, { now, fetcher });
    expect(fetcher).toHaveBeenCalledTimes(38);
    expect(JSON.parse(logs.mock.calls[0][0]).status).toBe("promoted");
  });
  it("holds on missing activation evidence even when the sensor is healthy", async () => {
    runGuard.mockImplementation(async ({ review }) => {
      expect(await review()).toEqual({ status: "unavailable", cleanWeeks: 0 });
      return { status: "blocked", policy: "none" };
    });
    for (const key of ["EVIDENCE_DB", "GUARD_ROLLBACK_VERIFIED", "GUARD_SENDERS_VERIFIED", "GUARD_COLLECT"])
      await runScheduled({ ...env, [key]: undefined }, { now, fetcher });
    examine.mockResolvedValue({ eligible: false });
    await runScheduled(env, { now, fetcher });
    expect(runGuard).toHaveBeenCalledTimes(5);
    expect(reviewReports).not.toHaveBeenCalled();
    expect(changePolicy).not.toHaveBeenCalled();
  });
  it("propagates only a generic cron failure for private errors or guard errors", async () => {
    readRecord.mockRejectedValue(Error("private-token private-zone"));
    await expect(runScheduled(env, { now, fetcher })).rejects.toThrow("DMARC guard failed");
    expect(JSON.stringify(logs.mock.calls)).not.toMatch(/private/);
    readRecord.mockResolvedValue(record);
    runGuard.mockResolvedValue({ status: "error", policy: "none" });
    await expect(runScheduled(env, { now, fetcher })).rejects.toThrow("DMARC guard failed");
  });
});
