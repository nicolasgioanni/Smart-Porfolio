import { appendFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dnsNames, observeDns } from "./dns.mjs";
import { observeSite, siteNames } from "./site.mjs";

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

export async function runObservability(mode, { dns = observeDns, site = observeSite } = {}) {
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
