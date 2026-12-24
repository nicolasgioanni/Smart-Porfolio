import { appendFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dnsNames, observeDns } from "./dns.mjs";
import { observeSite, siteNames } from "./site.mjs";
import { completedUtcWeeks, reviewPostmark } from "./postmark.mjs";

const validStatus = new Set(["pass", "fail", "unavailable"]);

// Missing, repeated, malformed or extra findings cannot create a pass or leak data.
function normalize(value, names) {
  const unavailable = () => names.map((check) => ({ check, status: "unavailable" }));
  if (!Array.isArray(value) || value.length !== names.length) return unavailable();
  const expected = new Set(names);
  const found = new Map();
  for (const item of value) {
    if (!item || !expected.has(item.check) || found.has(item.check) || !validStatus.has(item.status)) return unavailable();
    const result = { check: item.check, status: item.status };
    if (
      /^route-.*-status$/.test(item.check) &&
      Number.isSafeInteger(item.durationMs) &&
      item.durationMs >= 0 &&
      item.durationMs <= 60000
    )
      result.durationMs = item.durationMs;
    found.set(item.check, result);
  }
  return names.map((check) => found.get(check));
}

async function safeObserve(fn, names) {
  try {
    return normalize(await fn(), names);
  } catch {
    return normalize(null, names);
  }
}

export async function runObservability(
  mode,
  { dns = observeDns, site = observeSite, postmark = reviewPostmark, env = process.env, now = new Date() } = {}
) {
  if (mode === "public") {
    const [dnsFindings, siteFindings] = await Promise.all([
      safeObserve(async () => (await dns()).findings, dnsNames),
      safeObserve(site, siteNames)
    ]);
    const findings = [...dnsFindings, ...siteFindings];
    const counts = Object.fromEntries(
      ["pass", "fail", "unavailable"].map((status) => [status, findings.filter((item) => item.status === status).length])
    );
    const lines = [
      "## Portfolio health",
      "",
      "| Result | Checks |",
      "| --- | ---: |",
      `| Passed | ${counts.pass} |`,
      `| Failed | ${counts.fail} |`,
      `| Unavailable | ${counts.unavailable} |`
    ];
    const issues = findings.filter((finding) => finding.status !== "pass");
    if (issues.length) {
      lines.push("", "| Check | Result |", "| --- | --- |");
      for (const item of issues) lines.push(`| ${item.check.replaceAll("-", " ")} | ${item.status} |`);
    }
    lines.push("", "| Route | Response time |", "| --- | ---: |");
    for (const item of siteFindings.filter((finding) => /^route-.*-status$/.test(finding.check))) {
      const label = item.check.slice(6, -7).replaceAll("-", " ");
      const time = item.durationMs === undefined ? "Unavailable" : `${item.durationMs} ms`;
      lines.push(`| ${label} | ${time} |`);
    }
    const soc = `${counts.pass} ${counts.fail} ${counts.unavailable}`;
    return { markdown: `${lines.join("\n")}\n`, exitCode: counts.fail || counts.unavailable ? 1 : 0, soc };
  }
  if (mode === "postmark") {
    let result = { status: "unavailable", cleanWeeks: 0 };
    let policy;
    let dnsReady = false;
    const windows = completedUtcWeeks(now);
    try {
      const dnsResult = await dns();
      const findings = normalize(dnsResult?.findings, dnsNames);
      if (
        windows &&
        findings.every((finding) => finding.status === "pass") &&
        ["none", "quarantine", "reject"].includes(dnsResult.policy) &&
        typeof dnsResult.reportingUri === "string" &&
        /^mailto:re\+[A-Za-z0-9_-]+@dmarc\.postmarkapp\.com$/i.test(dnsResult.reportingUri)
      ) {
        dnsReady = true;
        policy = dnsResult.policy;
        const review = await postmark({
          token: env.POSTMARK_DMARC_TOKEN,
          policy: dnsResult.policy,
          reportingUri: dnsResult.reportingUri,
          now
        });
        if (
          review &&
          ["unconfigured", "unavailable", "insufficient", "investigate", "review"].includes(review.status) &&
          [0, 1, 2].includes(review.cleanWeeks) &&
          (review.status !== "review" || review.cleanWeeks === 2) &&
          (review.status !== "insufficient" || review.cleanWeeks < 2)
        )
          result = { status: review.status, cleanWeeks: review.cleanWeeks };
      }
    } catch {
      /* Do not expose provider or environment errors. */
    }
    const messages = {
      unconfigured: "UNCONFIGURED — Check the POSTMARK_DMARC_TOKEN secret and Postmark subscription configuration",
      unavailable: "UNAVAILABLE — The reporting review could not be completed",
      insufficient: "HOLD — Evidence is insufficient for a policy change",
      investigate: "INVESTIGATE — Review the reporting signals before changing policy",
      review:
        "REVIEW — Before changing policy, check each stage’s reporting window, confirm legitimate traffic independently, and verify the current policy and prior approvals"
    };
    const message = dnsReady
      ? messages[result.status]
      : "UNAVAILABLE — Check public DNS records and resolver agreement before reviewing Postmark";
    const date = (time) => new Date(time).toISOString().slice(0, 10);
    const weekRows = windows
      ? windows.map(([start, end], i) => `| Week ${i + 1} (UTC) | ${date(start)} to ${date(end)} (end exclusive) |`).join("\n")
      : "| UTC windows | Unavailable |";
    return {
      markdown: `## DMARC reporting\n\n${message}\n\n| Evidence | Result |\n| --- | --- |\n| Verified current policy | ${policy ?? "unavailable"} |\n| Clean weekly windows | ${result.cleanWeeks} |\n${weekRows}\n`,
      exitCode: ["unconfigured", "unavailable", "investigate"].includes(result.status) ? 1 : 0,
      soc: `${policy ?? "unavailable"} ${result.status} ${result.cleanWeeks}`
    };
  }
  return { markdown: "## Portfolio health\n\nUNAVAILABLE — Invalid observation mode\n", exitCode: 1 };
}

async function main() {
  const report = await runObservability(process.argv.length === 3 ? process.argv[2] : "");
  process.stdout.write(report.markdown);
  if (process.env.GITHUB_OUTPUT && report.soc) await appendFile(process.env.GITHUB_OUTPUT, `soc=${report.soc}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, report.markdown);
  process.exitCode = report.exitCode;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch(() => {
    process.stderr.write("Portfolio health unavailable\n");
    process.exitCode = 1;
  });
