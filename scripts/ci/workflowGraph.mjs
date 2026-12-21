import { applicationJobs, chromiumShards, securityJobs } from "./plan.mjs";

export const gateDependencies = Object.freeze([
  "resolve-candidate", "prepare-content", ...securityJobs, "dependency-review", ...applicationJobs
]);
const auxiliaryJobs = ["verify", "preview-environment", "deploy", "heartbeat"];
const sorted = (values) => [...values].sort().join(",");
const needs = (job) => typeof job?.needs === "string" ? [job.needs] : Array.isArray(job?.needs) ? job.needs : [];
const deployEligibilityTerms = Object.freeze([
  "!cancelled()",
  "github.event_name != 'pull_request'",
  "needs.verify.result == 'success'",
  "needs.verify.outputs.deploy == 'true'",
  "needs['preview-environment'].result == 'success'"
]);

function stepIndex(steps, predicate) {
  return Array.isArray(steps) ? steps.findIndex(predicate) : -1;
}

function builtOutputScanProblems(job) {
  const steps = job?.steps;
  const install = stepIndex(steps, (step) => step?.name === "Install checksum-verified built-output scanner" &&
    typeof step.run === "string" && /scripts\/security\/installPinnedTool\.mjs\s+gitleaks\s+/.test(step.run));
  const build = stepIndex(steps, (step) => step?.name === "Build once and seal the full candidate" &&
    step.run === "node scripts/ci/run.mjs build" &&
    step.env?.CI_GITLEAKS === "${{ runner.temp }}/smart-portfolio-tools/gitleaks/gitleaks");
  const receipt = stepIndex(steps, (step) => step?.name === "Upload immutable built-output scanner receipt" &&
    typeof step.uses === "string" && step.uses.startsWith("actions/upload-artifact@") &&
    step.with?.name === "${{ steps.evidence.outputs.scan_receipt_name }}" &&
    step.with?.path === "${{ steps.evidence.outputs.scan_receipt_path }}" &&
    step.with?.["if-no-files-found"] === "error");
  const release = stepIndex(steps, (step) => step?.name === "Upload immutable release" &&
    typeof step.uses === "string" && step.uses.startsWith("actions/upload-artifact@"));
  if ([install, build, receipt, release].some((index) => index < 0)) {
    return ["build-and-package must install, run, record, and upload the sealed-output Gitleaks admission."];
  }
  if (!(install < build && build < receipt && receipt < release)) {
    return ["The sealed-output Gitleaks receipt must be emitted before release upload."];
  }
  return [];
}

function codeqlReportProblems(job) {
  const steps = job?.steps;
  const analyze = stepIndex(steps, (step) => step?.id === "analyze" &&
    step.uses?.startsWith("github/codeql-action/analyze@") && step.with?.upload === "never" &&
    step.with?.["upload-database"] === false && step.with?.output === "${{ runner.temp }}/smart-portfolio-codeql-sarif");
  const validate = stepIndex(steps, (step) => step?.env?.SARIF_OUTPUT === "${{ steps.analyze.outputs.sarif-output }}" &&
    typeof step.run === "string" && step.run.includes('node scripts/security/checkSarif.mjs "${sarif_files[0]}"'));
  const receipt = stepIndex(steps, (step) => step?.run === "node scripts/ci/run.mjs source-receipt");
  const upload = stepIndex(steps, (step) => step?.uses?.startsWith("github/codeql-action/upload-sarif@"));
  if ([analyze, validate, receipt].some((index) => index < 0) || !(analyze < validate && validate < receipt) || upload !== -1) {
    return ["CodeQL must write SARIF outside the checkout, validate it privately, and then record source evidence."];
  }
  return [];
}

function deployEligibilityProblems(value) {
  if (typeof value !== "string") return ["Deployment must have an explicit eligibility expression."];
  const expression = value.trim().match(/^\$\{\{\s*([\s\S]*?)\s*\}\}$/)?.[1];
  if (!expression) return ["Deployment must have an explicit GitHub Actions eligibility expression."];

  const problems = [];
  if (expression.includes("||")) problems.push("Deployment eligibility must not use an OR bypass.");
  if (/\balways\s*\(/.test(expression)) problems.push("Deployment eligibility must not use always().");
  const terms = expression.split(/\s*&&\s*/).map((term) => term.trim()).filter(Boolean);
  const labels = new Map([
    ["!cancelled()", "block cancellation"],
    ["github.event_name != 'pull_request'", "exclude pull requests"],
    ["needs.verify.result == 'success'", "require explicit verify success"],
    ["needs.verify.outputs.deploy == 'true'", "require the exact deploy output"],
    ["needs['preview-environment'].result == 'success'", "require preview environment preflight success"]
  ]);
  for (const [term, label] of labels) {
    const occurrences = terms.filter((candidate) => candidate === term).length;
    if (occurrences === 0) problems.push(`Deployment eligibility must ${label}.`);
    if (occurrences > 1) problems.push(`Deployment eligibility must contain ${term} exactly once.`);
  }
  const unexpected = terms.filter((term) => !deployEligibilityTerms.includes(term));
  if (unexpected.length) problems.push("Deployment eligibility contains an unapproved bypass or substitute.");
  return problems;
}

export function workflowEvents(value) {
  const events = typeof value === "string" ? [value] : Array.isArray(value) ? value :
    value && typeof value === "object" ? Object.keys(value) : [];
  if (events.length === 0 || events.some((event) => typeof event !== "string" || !event) || new Set(events).size !== events.length) throw new Error("Workflow events are malformed.");
  return events;
}

// Consume parsed YAML. This enforces responsibilities and graph edges. Only
// the sealed-output scan and CodeQL report have ordering contracts; other setup remains free.
export function validateWorkflowGraph(workflow) {
  const problems = [];
  if (workflow?.name !== "CI") problems.push("Preserve the CI workflow identity.");
  const jobs = workflow?.jobs;
  if (!jobs || typeof jobs !== "object" || Array.isArray(jobs)) throw new Error("Workflow jobs are missing.");
  if (sorted(Object.keys(jobs)) !== sorted([...gateDependencies, ...auxiliaryJobs])) problems.push("Every validation job must be registered in the gate contract; auxiliary jobs are explicit.");
  if (jobs.verify?.name !== "verify") problems.push("Preserve the verify check identity.");
  if (sorted(needs(jobs.verify)) !== sorted(gateDependencies)) problems.push("verify must directly depend on every required validator and producer.");
  if (!/^\s*(?:\$\{\{\s*)?always\(\)(?:\s*\}\})?\s*$/.test(jobs.verify?.if ?? "")) problems.push("Only complete lightweight result evaluation may define verify acceptance.");
  if (!needs(jobs["prepare-content"]).includes("resolve-candidate")) problems.push("Content preparation must consume the resolved candidate.");
  const preparation = jobs["prepare-content"];
  const steps = preparation?.steps ?? [];
  const install = steps.findIndex((step) => step.run === "npm ci");
  const preflight = steps.findIndex((step) => step.id === "preflight" && step.run === "node scripts/ci/dependencyPreflight.mjs");
  const prepare = steps.findIndex((step) => step.id === "prepare" && step.run === "node scripts/ci/run.mjs prepare");
  const uploads = steps.flatMap((step, index) => step.uses?.startsWith("actions/upload-artifact@") ? [index] : []);
  if (install < 0 || preflight <= install || prepare <= preflight || !uploads.length || uploads.some((index) => index <= preflight) ||
      steps[preflight]?.if !== "${{ github.event_name == 'pull_request' && needs['resolve-candidate'].outputs.obsolete != 'true' }}" ||
      steps[preflight]?.env !== undefined || steps[preflight]?.["continue-on-error"] !== undefined ||
      preparation?.outputs?.preflight_result !== "${{ steps.preflight.outcome || 'skipped' }}") {
    problems.push("Dependency preflight must run after locked install and before preparation and uploads, with a visible outcome.");
  }
  for (const name of [...securityJobs, "dependency-review"]) {
    if (sorted(needs(jobs[name])) !== "resolve-candidate") problems.push(`${name} must run independently after candidate resolution.`);
    if (name !== "dependency-review" && jobs[name]?.if !== undefined) problems.push(`${name} must run for every candidate plan.`);
  }
  for (const name of applicationJobs) {
    const dependencies = needs(jobs[name]);
    if (!dependencies.includes("prepare-content") || !dependencies.includes("resolve-candidate")) problems.push(`${name} must consume the exact candidate and snapshot.`);
    if (name === "export-check") {
      if (!dependencies.includes("build-and-package")) problems.push("Export checks must consume the built candidate.");
    } else if (dependencies.some((dependency) => applicationJobs.includes(dependency))) {
      problems.push(`${name} must not serialize independent validators or builds.`);
    }
  }
  problems.push(...builtOutputScanProblems(jobs["build-and-package"]));
  problems.push(...codeqlReportProblems(jobs.codeql));
  const preview = jobs["preview-environment"];
  if (!needs(jobs.deploy).includes("preview-environment") ||
      jobs.deploy?.environment !== "${{ needs['preview-environment'].outputs.environment }}" ||
      jobs.deploy?.env?.PREVIEW_ACCESS_ENABLED !== "${{ needs['preview-environment'].outputs.enabled }}" ||
      sorted(needs(preview)) !== sorted(["resolve-candidate", "prepare-content", "verify"]) ||
      preview?.if !== "${{ !cancelled() && github.event_name != 'pull_request' && needs.verify.result == 'success' && needs.verify.outputs.deploy == 'true' }}" ||
      sorted(Object.keys(preview?.permissions ?? {})) !== "actions,contents" ||
      preview.permissions.actions !== "read" || preview.permissions.contents !== "read" ||
      preview?.outputs?.environment !== "${{ steps.check.outputs.environment }}" ||
      preview?.outputs?.enabled !== "${{ steps.check.outputs.enabled }}" ||
      !preview?.steps?.some((step) => step.id === "check" && step.run === "node scripts/ci/previewEnvironment.mjs" &&
        step.env?.GH_TOKEN === "${{ github.token }}" && step.env?.PREVIEW_ACCESS_ENABLED === "${{ vars.PREVIEW_ACCESS_ENABLED }}" &&
        step.env?.CI_DEPLOY_TARGET === "${{ needs['prepare-content'].outputs.target }}" && Object.keys(step.env).length === 3)) problems.push("Deployment must use the validated preview environment selection.");
  if (!needs(jobs.deploy).includes("verify")) problems.push("Deployment must depend on verify.");
  problems.push(...deployEligibilityProblems(jobs.deploy?.if));
  if (jobs.deploy?.concurrency?.["cancel-in-progress"] !== false) problems.push("An active deployment must never be interrupted by concurrency.");
  const parentCancellation = workflow.concurrency?.["cancel-in-progress"];
  const prCancellation = typeof parentCancellation === "string" && /^\s*\$\{\{\s*github\.event_name\s*==\s*'pull_request'\s*\}\}\s*$/.test(parentCancellation);
  if (parentCancellation !== undefined && parentCancellation !== false && !prCancellation) problems.push("Trusted parent workflows must not cancel active deployment.");
  if (needs(jobs.heartbeat).length !== 0) problems.push("Heartbeat maintenance must remain independent of release acceptance.");
  const browser = jobs["browser-e2e"];
  if (sorted(browser?.strategy?.matrix?.shard ?? []) !== sorted(chromiumShards) || browser?.strategy?.["fail-fast"] !== false) problems.push("Chromium requires both native shards with fail-fast disabled.");
  const events = workflowEvents(workflow.on);
  const allowedEvents = ["push", "pull_request", "schedule", "workflow_dispatch"];
  if (events.some((event) => !allowedEvents.includes(event))) problems.push("Unreviewed event or cross-workflow acceptance trigger.");
  if (allowedEvents.some((event) => !events.includes(event))) problems.push("Every reviewed event must retain its validation contract.");
  for (const [name, job] of Object.entries(jobs)) {
    if (job?.["continue-on-error"]) problems.push(`${name} must not suppress a failed job.`);
    if (job?.secrets === "inherit") problems.push(`${name} must not inherit broad secrets.`);
    if (name !== "deploy" && name !== "heartbeat" && job?.environment) problems.push(`${name} must not enter a protected deployment environment.`);
  }
  if (problems.length) throw new Error(`CI graph contract failed:\n${problems.join("\n")}`);
  return true;
}
