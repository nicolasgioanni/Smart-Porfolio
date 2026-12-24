import { fileURLToPath } from "node:url";
import path from "node:path";
import { writeOutputs } from "./resolve.mjs";
import { parsePlan, recordDigest } from "./plan.mjs";
import { gateDependencies } from "./workflowGraph.mjs";
import { parseArtifactReference } from "./snapshot.mjs";
import { artifactName } from "./githubEvidence.mjs";
import { checkedCandidate, currentProducer, jsonEnvironment } from "./context.mjs";

const githubResults = new Set(["success", "failure", "cancelled", "skipped"]);

// Diagnostics are advisory only. Never print arbitrary needs keys, outputs, or
// invalid result values: these can contain provider data or untrusted text.
export function upstreamDiagnostics(needs) {
  const status = (value) => githubResults.has(value) ? value : "unknown";
  const entries = gateDependencies.map((job) => [job, status(needs?.[job]?.result)])
    .filter(([, result]) => result !== "success")
    .map(([job, result]) => `${job}=${result}`);
  if (needs?.["prepare-content"]?.result !== "success") {
    entries.push(`prepare-content preflight=${status(needs?.["prepare-content"]?.outputs?.preflight_result)}`);
  }
  return entries.length ? `Upstream results: ${entries.join(", ")}.` : "Upstream results: all jobs reported success.";
}

function parseOutput(value, name, parse) {
  if (value === undefined || value === "") throw new Error(`Missing prepared output: ${name}.`);
  try {
    if (typeof value !== "string") throw new Error();
    return parse(JSON.parse(value));
  } catch { throw new Error(`Malformed prepared output: ${name}.`); }
}

// A skipped producer can omit its output entirely. Only plans that do not
// produce that artifact may normalize an absent value to null; present values
// still go through strict parsing and the aggregate's role/evidence checks.
export function preparedReferences(plan, needs) {
  const reference = (value, name, required) => {
    if ((value === undefined || value === "") && !required) return null;
    return parseOutput(value, name, parseArtifactReference);
  };
  return {
    snapshot: reference(needs?.["prepare-content"]?.outputs?.snapshot_reference, "snapshot_reference", plan.mode !== "obsolete"),
    discovery: reference(needs?.["prepare-content"]?.outputs?.discovery_reference, "discovery_reference", plan.mode === "full"),
    release: reference(needs?.["build-and-package"]?.outputs?.release_reference, "release_reference", plan.mode === "full")
  };
}

export function uploadedReference(environment = process.env) {
  const role = environment.CI_ARTIFACT_ROLE;
  const identity = { snapshot: ["prepare-content", "content"], discovery: ["prepare-content", "browsers"],
    release: ["build-and-package", "candidate"] }[role];
  if (!identity) throw new Error("Unexpected artifact producer role.");
  const [job, validator] = identity, producer = currentProducer(job, environment);
  if (!/^[1-9][0-9]*$/.test(environment.CI_ARTIFACT_ID ?? "")) throw new Error("Upload did not return an immutable artifact ID.");
  return parseArtifactReference({ schemaVersion: 1, role, producer,
    name: artifactName({ role, validator, producer }), id: Number(environment.CI_ARTIFACT_ID),
    digest: environment.CI_ARTIFACT_DIGEST, recordDigest: environment.CI_RECORD_DIGEST });
}

export async function run(command, environment = process.env) {
  switch (command) {
    case "prepare": return (await import("./prepare.mjs")).prepareCandidate({ environment });
    case "reference": return { reference: JSON.stringify(uploadedReference(environment)) };
    case "restore": return (await import("./consume.mjs")).restoreAcceptedInputs({ environment });
    case "receipt": return (await import("./consume.mjs")).writeValidationEvidence({ environment, validator: environment.GITHUB_JOB });
    case "source-receipt": return (await import("./consume.mjs")).writeSourceEvidence({ environment });
    case "browser": return (await import("./browserRun.mjs")).runBrowserValidation({ environment });
    case "build": return (await import("./releaseStages.mjs")).buildCandidate({ environment });
    case "export": return (await import("./releaseStages.mjs")).validateExport({ environment });
    case "deployment-prepare": return (await import("./deployment.mjs")).prepareDeployment({ environment });
    case "deploy": return (await import("./deployment.mjs")).executeDeployment({ environment });
    case "verify": {
      let needs;
      try {
        needs = jsonEnvironment("CI_NEEDS", environment);
        const plan = parseOutput(needs["prepare-content"]?.outputs?.plan, "plan", parsePlan);
        const provider = needs["prepare-content"]?.outputs?.test_provider;
        if (provider === undefined || provider === "") throw new Error("Missing prepared output: test_provider.");
        if (!["native", "circleci"].includes(provider)) throw new Error("Malformed prepared output: test_provider.");
        if (recordDigest(checkedCandidate(environment)) !== recordDigest(plan.candidate)) throw new Error("Aggregate candidate differs from the prepared plan.");
        const result = await (await import("./gate.mjs")).verifyCompleteEvidence({ plan, results: needs, provider,
          currentAttempt: currentProducer("verify", environment).attempt, references: preparedReferences(plan, needs) }, { token: environment.GH_TOKEN, environment });
        console.log(JSON.stringify({ mode: result.mode, accepted: result.accepted, deploy: result.deploy, summaries: result.summaries }));
        return { accepted: String(result.accepted), deploy: String(result.deploy), plan: JSON.stringify(plan),
          acceptance: JSON.stringify(result) };
      } catch (error) {
        console.error(upstreamDiagnostics(needs));
        throw error;
      }
    }
    default: throw new Error("Unsupported CI operation.");
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) throw new Error("Usage: node scripts/ci/run.mjs <operation>");
    await writeOutputs(await run(process.argv[2]));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "CI operation failed.");
    process.exitCode = 1;
  }
}
