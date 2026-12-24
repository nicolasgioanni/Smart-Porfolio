import { describe, expect, it, vi } from "vitest";
import { preparedReferences, run, upstreamDiagnostics } from "./run.mjs";

describe("aggregate upstream diagnostics", () => {
  it("reports preparation and preflight failure without requiring a plan or emitting outputs", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const needs = {
      "prepare-content": { result: "failure", outputs: { preflight_result: "failure", plan: "sensitive-marker-plan" } },
      "resolve-candidate": { result: "success" },
      quality: { result: "skipped" },
      "untrusted-job-marker": { result: "failure" }
    };
    try {
      await expect(run("verify", { CI_NEEDS: JSON.stringify(needs) })).rejects.toThrow("Malformed prepared output: plan");
      const message = error.mock.calls[0][0];
      expect(message).toContain("prepare-content=failure");
      expect(message).toContain("prepare-content preflight=failure");
      expect(message).toContain("quality=skipped");
      expect(message).not.toContain("sensitive-marker");
    } finally { error.mockRestore(); }
  });

  it("accepts only known status literals and never reports untrusted input", () => {
    const result = upstreamDiagnostics({ "prepare-content": { result: "sensitive-marker", outputs: { preflight_result: "sensitive-marker" } } });
    expect(result).toContain("prepare-content=unknown");
    expect(result).toContain("prepare-content preflight=unknown");
    expect(result).not.toContain("sensitive-marker");
  });

  it("fails closed with malformed needs and does not echo its contents", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await expect(run("verify", { CI_NEEDS: "sensitive-marker{" })).rejects.toThrow("CI_NEEDS is not valid JSON");
      expect(error.mock.calls[0][0]).not.toContain("sensitive-marker");
    } finally { error.mockRestore(); }
  });
});

describe("prepared artifact outputs", () => {
  const artifact = (role) => ({
    schemaVersion: 1, id: 7, name: `${role}-fixture`, role,
    digest: "a".repeat(64), recordDigest: "b".repeat(64),
    producer: { runId: 12345, runNumber: 350, attempt: 1, job: role === "release" ? "build-and-package" : "prepare-content" }
  });
  const encoded = (role) => JSON.stringify(artifact(role));
  const needs = (outputs, buildOutputs) => ({
    "prepare-content": { result: "success", outputs },
    "build-and-package": { result: "skipped", ...(buildOutputs === undefined ? {} : { outputs: buildOutputs }) }
  });

  it("normalizes only omitted outputs from skipped producers in hosted-shaped unchanged and obsolete plans", () => {
    const unchanged = needs({ mode: "unchanged", plan: "present", test_provider: "native", snapshot_reference: encoded("snapshot") });
    expect(preparedReferences({ mode: "unchanged" }, unchanged)).toEqual({ snapshot: artifact("snapshot"), discovery: null, release: null });
    const obsolete = needs({ mode: "obsolete", plan: "present", test_provider: "native" });
    expect(preparedReferences({ mode: "obsolete" }, obsolete)).toEqual({ snapshot: null, discovery: null, release: null });
    expect(preparedReferences({ mode: "unchanged" }, needs({ snapshot_reference: encoded("snapshot"), discovery_reference: "" }, { release_reference: "" }))).toEqual({ snapshot: artifact("snapshot"), discovery: null, release: null });
  });

  it("requires every reference that a plan produces", () => {
    for (const mode of ["unchanged", "full"]) {
      expect(() => preparedReferences({ mode }, needs({}))).toThrow("Missing prepared output: snapshot_reference");
    }
    expect(() => preparedReferences({ mode: "full" }, needs({ snapshot_reference: encoded("snapshot") }))).toThrow("Missing prepared output: discovery_reference");
    expect(() => preparedReferences({ mode: "full" }, needs({ snapshot_reference: encoded("snapshot"), discovery_reference: encoded("discovery") }))).toThrow("Missing prepared output: release_reference");
    expect(preparedReferences({ mode: "full" }, needs({ snapshot_reference: encoded("snapshot"), discovery_reference: encoded("discovery") }, { release_reference: encoded("release") })).release).toEqual(artifact("release"));
  });

  it("fails malformed present references without exposing input, including for skipped producers", () => {
    for (const invalid of [null, false, {}, "null", "{}", "SECRET malformed"]) {
      expect(() => preparedReferences({ mode: "unchanged" }, needs({ snapshot_reference: encoded("snapshot"), discovery_reference: invalid }))).toThrow("Malformed prepared output: discovery_reference");
      expect(() => preparedReferences({ mode: "obsolete" }, needs({ snapshot_reference: invalid }))).toThrow("Malformed prepared output: snapshot_reference");
    }
  });

  it("preserves unexpected and wrong-role references for the complete gate to reject", () => {
    const unexpected = preparedReferences({ mode: "unchanged" }, needs({ snapshot_reference: encoded("snapshot"), discovery_reference: encoded("discovery") }, { release_reference: encoded("release") }));
    expect(unexpected.discovery).toEqual(artifact("discovery"));
    expect(unexpected.release).toEqual(artifact("release"));
    const wrongRole = preparedReferences({ mode: "unchanged" }, needs({ snapshot_reference: encoded("release") }));
    expect(wrongRole.snapshot.role).toBe("release");
  });
});
