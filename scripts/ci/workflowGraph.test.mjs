import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applicationJobs, delegatedJobs, securityJobs } from "./plan.mjs";
import { gateDependencies, validateWorkflowGraph, workflowEvents } from "./workflowGraph.mjs";
import { validateWorkflowYaml } from "./workflowYaml.mjs";

const projectRoot = path.resolve(import.meta.dirname, "..", "..");
const workflowPath = path.join(projectRoot, ".github", "workflows", "ci.yml");
const deployEligibility = "${{ !cancelled() && github.event_name != 'pull_request' && needs.verify.result == 'success' && needs.verify.outputs.deploy == 'true' && needs['preview-environment'].result == 'success' }}";
const builtOutputScanSteps = [
  { name: "Install checksum-verified built-output scanner", run: "node scripts/security/installPinnedTool.mjs gitleaks /runner/tools > /dev/null" },
  { name: "Build once and seal the full candidate", run: "node scripts/ci/run.mjs build", env: { CI_GITLEAKS: "${{ runner.temp }}/smart-portfolio-tools/gitleaks/gitleaks" } },
  { name: "Upload immutable built-output scanner receipt", uses: "actions/upload-artifact@pin", with: {
    name: "${{ steps.evidence.outputs.scan_receipt_name }}", path: "${{ steps.evidence.outputs.scan_receipt_path }}", "if-no-files-found": "error"
  } },
  { name: "Upload immutable release", uses: "actions/upload-artifact@pin" }
];

function workflow() {
  return { name: "CI", on: { push: {}, pull_request: {}, schedule: [], workflow_dispatch: {} }, jobs: {
    "resolve-candidate": {}, "prepare-content": { needs: "resolve-candidate", outputs: { preflight_result: "${{ steps.preflight.outcome || 'skipped' }}" }, steps: [
      { run: "npm ci" },
      { id: "preflight", run: "node scripts/ci/dependencyPreflight.mjs", if: "${{ github.event_name == 'pull_request' && needs['resolve-candidate'].outputs.obsolete != 'true' }}" },
      { id: "prepare", run: "node scripts/ci/run.mjs prepare" }, { uses: "actions/upload-artifact@pin" }
    ] },
    ...Object.fromEntries([...securityJobs, "dependency-review"].map((name) => [name, { needs: "resolve-candidate" }])),
    codeql: { needs: "resolve-candidate", steps: [
      { id: "analyze", uses: "github/codeql-action/analyze@pin", with: { upload: "never", "upload-database": false, output: "${{ runner.temp }}/smart-portfolio-codeql-sarif" } },
      { env: { SARIF_OUTPUT: "${{ steps.analyze.outputs.sarif-output }}" }, run: 'node scripts/security/checkSarif.mjs "${sarif_files[0]}"' },
      { run: "node scripts/ci/run.mjs source-receipt" }
    ] },
    ...Object.fromEntries(applicationJobs.map((name) => [name, { needs: ["resolve-candidate", "prepare-content", ...(name === "export-check" ? ["build-and-package"] : [])] }])),
    "browser-e2e": { needs: ["resolve-candidate", "prepare-content"], strategy: { matrix: { shard: ["1/2", "2/2"] }, "fail-fast": false } },
    "build-and-package": { needs: ["resolve-candidate", "prepare-content"], steps: structuredClone(builtOutputScanSteps) },
    verify: { name: "verify", needs: [...gateDependencies], if: "always()" },
    "preview-environment": { needs: ["resolve-candidate", "verify", "prepare-content"], if: "${{ !cancelled() && github.event_name != 'pull_request' && needs.verify.result == 'success' && needs.verify.outputs.deploy == 'true' }}", permissions: { contents: "read", actions: "read" }, outputs: { environment: "${{ steps.check.outputs.environment }}", enabled: "${{ steps.check.outputs.enabled }}" }, steps: [{ id: "check", run: "node scripts/ci/previewEnvironment.mjs", env: { GH_TOKEN: "${{ github.token }}", PREVIEW_ACCESS_ENABLED: "${{ vars.PREVIEW_ACCESS_ENABLED }}", CI_DEPLOY_TARGET: "${{ needs['prepare-content'].outputs.target }}" } }] },
    deploy: { environment: "${{ needs['preview-environment'].outputs.environment }}", env: { PREVIEW_ACCESS_ENABLED: "${{ needs['preview-environment'].outputs.enabled }}" }, needs: ["verify", "prepare-content", "build-and-package", "preview-environment"], if: deployEligibility, concurrency: { group: "deployment-target", "cancel-in-progress": false } },
    heartbeat: {}
  } };
}

describe("CI graph responsibilities", () => {
  it("routes only the five delegated validators and retains native build and source checks", async () => {
    const value = validateWorkflowYaml(await readFile(workflowPath, "utf8"));
    const guard = "${{ needs['prepare-content'].outputs.mode == 'full' && needs['prepare-content'].outputs.test_provider == 'native' }}";
    for (const job of delegatedJobs) expect(value.jobs[job].if).toBe(guard);
    for (const job of ["build-and-package", "export-check"]) expect(value.jobs[job].if).toBe("${{ needs['prepare-content'].outputs.mode == 'full' }}");
    expect(value.jobs["prepare-content"].outputs.test_provider).toBe("${{ steps.prepare.outputs.test_provider }}");
    for (const job of ["prepare-content", "verify"]) {
      expect(value.jobs[job].steps.find((step) => step.uses?.startsWith("actions/checkout@")).with["fetch-depth"])
        .toBe("${{ github.event_name == 'pull_request' && '0' || '1' }}");
    }
    expect(value.jobs.verify.permissions).toEqual({ contents: "read", actions: "read", "pull-requests": "read" });
    expect(value.jobs.verify["timeout-minutes"]).toBeGreaterThanOrEqual(35);
    expect(value.jobs.verify.steps.some((step) => step.run?.includes("npm ci"))).toBe(false);
  });
  it("requires the preflight between install and artifact production", () => {
    for (const change of [
      (job) => job.steps.splice(1, 1),
      (job) => { job.steps[1]["continue-on-error"] = true; },
      (job) => { job.steps[1].env = { GH_TOKEN: "token" }; },
      (job) => { job.steps[1].if = "true"; },
      (job) => { job.outputs.preflight_result = ""; },
      (job) => job.steps.reverse()
    ]) {
      const value = workflow(); change(value.jobs["prepare-content"]);
      expect(() => validateWorkflowGraph(value)).toThrow("Dependency preflight");
    }
  });
  it("permits arbitrary job ordering while retaining acceptance edges", () => {
    const value = workflow(); value.jobs = Object.fromEntries(Object.entries(value.jobs).reverse());
    expect(validateWorkflowGraph(value)).toBe(true);
  });
  it("detects every omitted required dependency and every disconnected new job", () => {
    for (const job of gateDependencies) {
      const value = workflow(); value.jobs.verify.needs = value.jobs.verify.needs.filter((name) => name !== job);
      expect(() => validateWorkflowGraph(value)).toThrow("directly depend");
    }
    const added = workflow(); added.jobs["forgotten-validator"] = {};
    expect(() => validateWorkflowGraph(added)).toThrow("registered");
  });
  it("rejects missing shards and short-circuited evidence", () => {
    for (const patch of [{ matrix: { shard: ["1/2"] }, "fail-fast": false }, { matrix: { shard: ["1/2", "2/2"] }, "fail-fast": true }]) {
      const value = workflow(); value.jobs["browser-e2e"].strategy = patch;
      expect(() => validateWorkflowGraph(value)).toThrow("both native shards");
    }
    const value = workflow(); value.jobs.verify.if = "success()";
    expect(() => validateWorkflowGraph(value)).toThrow("lightweight");
  });
  it("keeps source security and maintenance independent and build/export ordered", () => {
    for (const change of [
      (value) => value.jobs.codeql.needs.push("quality"),
      (value) => { value.jobs["history-secrets"].if = "false"; },
      (value) => { value.jobs.heartbeat.needs = "verify"; },
      (value) => { value.jobs["export-check"].needs = ["resolve-candidate", "prepare-content"]; },
      (value) => { value.jobs["build-and-package"].needs.push("unit-integration"); }
    ]) {
      const value = workflow(); value.jobs.codeql.needs = ["resolve-candidate"]; change(value);
      expect(() => validateWorkflowGraph(value)).toThrow();
    }
  });
  it("keeps CodeQL reports outside the checkout and validates privately before receipt", () => {
    for (const change of [
      (steps) => { steps.find((step) => step.id === "analyze").with.output = "sarif-results"; },
      (steps) => { steps.find((step) => step.id === "analyze").with.output = "${{ runner.temp }}/../workspace/report"; },
      (steps) => { steps.find((step) => step.id === "analyze").with.upload = "always"; },
      (steps) => { delete steps.find((step) => step.id === "analyze").with["upload-database"]; },
      (steps) => { steps.find((step) => step.id === "analyze").with["upload-database"] = true; },
      (steps) => { steps.find((step) => step.env?.SARIF_OUTPUT).env.SARIF_OUTPUT = "sarif-results"; },
      (steps) => { steps.push({ uses: "github/codeql-action/upload-sarif@pin" }); },
      (steps) => { const index = steps.findIndex((step) => step.env?.SARIF_OUTPUT); steps.splice(index, 1); }
    ]) {
      const value = workflow();
      change(value.jobs.codeql.steps);
      expect(() => validateWorkflowGraph(value)).toThrow(/CodeQL must write SARIF outside/);
    }
  });
  it("requires a sealed-output scanner receipt before artifact upload", () => {
    for (const change of [
      (value) => { value.jobs["build-and-package"].steps.shift(); },
      (value) => { delete value.jobs["build-and-package"].steps[1].env.CI_GITLEAKS; },
      (value) => { value.jobs["build-and-package"].steps.splice(2, 1); },
      (value) => { [value.jobs["build-and-package"].steps[2], value.jobs["build-and-package"].steps[3]] = [value.jobs["build-and-package"].steps[3], value.jobs["build-and-package"].steps[2]]; }
    ]) {
      const value = workflow(); change(value);
      expect(() => validateWorkflowGraph(value)).toThrow(/sealed-output Gitleaks/);
    }
  });
  it("rejects deployment cancellation, bypass paths and broad privilege", () => {
    for (const change of [
      (value) => { value.jobs.deploy.needs = ["build-and-package"]; },
      (value) => { value.jobs["preview-environment"].if = "always()"; },
      (value) => { value.jobs["preview-environment"].permissions.actions = "write"; },
      (value) => { value.jobs.deploy.environment = "preview"; },
      (value) => { value.jobs.deploy.concurrency["cancel-in-progress"] = true; },
      (value) => { value.concurrency = { "cancel-in-progress": true }; },
      (value) => { value.concurrency = { "cancel-in-progress": "${{ true }}" }; },
      (value) => { value.on.workflow_run = {}; },
      (value) => { value.jobs.quality["continue-on-error"] = true; },
      (value) => { value.jobs.quality.environment = "production"; },
      (value) => { value.jobs.quality.secrets = "inherit"; }
    ]) {
      const value = workflow(); change(value); expect(() => validateWorkflowGraph(value)).toThrow();
    }
  });
  it("requires every parsed deployment eligibility guard and rejects status bypasses", async () => {
    const source = await readFile(workflowPath, "utf8");
    expect(validateWorkflowYaml(source).jobs.deploy.if).toBe(deployEligibility);

    const cases = [
      [deployEligibility.replace("!cancelled() && ", ""), "block cancellation"],
      [deployEligibility.replace("github.event_name != 'pull_request' && ", ""), "exclude pull requests"],
      [deployEligibility.replace("needs.verify.result == 'success' && ", ""), "explicit verify success"],
      [deployEligibility.replace(" && needs.verify.outputs.deploy == 'true'", ""), "exact deploy output"],
      [deployEligibility.replace("!cancelled() && ", "always() && "), "must not use always"],
      [deployEligibility.replace(" && ", " || "), "must not use an OR bypass"]
    ];
    for (const [guard, message] of cases) {
      expect(() => validateWorkflowYaml(source.replace(deployEligibility, guard))).toThrow(message);
    }
  });
  it("admits only reviewed events across every YAML on representation", () => {
    expect(workflowEvents("push")).toEqual(["push"]);
    expect(workflowEvents(["push", "pull_request"])).toEqual(["push", "pull_request"]);
    for (const on of ["pull_request_target", ["push", "pull_request_target"], { push: null, pull_request_target: null }, { workflow_run: null }]) {
      expect(() => validateWorkflowGraph({ ...workflow(), on })).toThrow("Unreviewed event");
    }
    for (const on of [null, [], ["push", "push"], [null]]) expect(() => workflowEvents(on)).toThrow("malformed");
    expect(() => validateWorkflowGraph({ ...workflow(), on: { push: null } })).toThrow("Every reviewed event");
  });
});
