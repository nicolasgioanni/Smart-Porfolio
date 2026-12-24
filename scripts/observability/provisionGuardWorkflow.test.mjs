// @vitest-environment node
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { parseWorkflowYaml } from "../ci/workflowYaml.mjs";

const workflow = parseWorkflowYaml(await readFile(new URL("../../.github/workflows/provision-guard.yml", import.meta.url), "utf8"));
const job = workflow.jobs.provision;
const step = job.steps[0];
const script = step.run.match(/^node <<'NODE'\n([\s\S]*)\nNODE\n?$/)?.[1];
const account = "a".repeat(32);
const editor = "synthetic-editor";
const token = "synthetic-postmark-token";
const base = `https://api.cloudflare.com/client/v4/accounts/${account}/workers/scripts/portfolio-dmarc-guard`;
const safeBindings = [
  { name: "GUARD_ARMED", type: "plain_text", text: "false" },
  { name: "GUARD_COLLECT", type: "plain_text", text: "false" }
];

async function run({ bindings = safeBindings, env = {}, putResult = { name: "POSTMARK_DMARC_TOKEN", type: "secret_text" }, responseOverrides = {} } = {}) {
  const calls = [];
  const output = [];
  const process = { env: { CLOUDFLARE_ACCOUNT_ID: account, GUARD_SETUP_EDITOR: editor, POSTMARK_DMARC_TOKEN: token, ...env }, exitCode: 0 };
  const fetch = async (url, options) => {
    calls.push({ url, options });
    const result = options.method === "PUT" ? putResult : { bindings };
    return { ok: true, redirected: false, json: async () => ({ success: true, errors: [], result }), ...responseOverrides };
  };
  await vm.runInNewContext(script, { process, fetch, AbortSignal, console: { error: (...args) => output.push(args.join(" ")) } });
  return { calls, output, exitCode: process.exitCode };
}

describe("one-use guard provisioning workflow", () => {
  it("admits only the trusted manual first attempt with no repository permissions or actions", () => {
    expect(workflow.on).toEqual({ workflow_dispatch: null });
    expect(workflow.permissions).toEqual({});
    expect(workflow.concurrency).toBe("provision-portfolio-dmarc-guard");
    expect(Object.keys(workflow.jobs)).toEqual(["provision"]);
    expect(job.if).toBe("github.repository == 'nicolasgioanni/Smart-Porfolio' && github.repository_id == '1285636508' && github.actor == 'nicolasgioanni' && github.triggering_actor == 'nicolasgioanni' && github.ref == 'refs/heads/main' && github.workflow_sha == github.sha && github.run_attempt == '1'");
    expect(job["runs-on"]).toBe("ubuntu-24.04");
    expect(job["timeout-minutes"]).toBe(5);
    expect(job.environment).toEqual({ name: "postmark-monitor", deployment: false });
    expect(job.steps).toHaveLength(1);
    expect(step.env).toEqual({ CLOUDFLARE_ACCOUNT_ID: "${{ secrets.CLOUDFLARE_ACCOUNT_ID }}", GUARD_SETUP_EDITOR: "${{ secrets.GUARD_SETUP_EDITOR }}", POSTMARK_DMARC_TOKEN: "${{ secrets.POSTMARK_DMARC_TOKEN }}" });
    expect(script).toBeTruthy();
  });
  it("writes only the approved binding to the fixed Worker after checking settings", async () => {
    const result = await run();
    expect(result.exitCode).toBe(0);
    expect(result.output).toEqual([]);
    expect(result.calls.map(call => call.url)).toEqual([`${base}/settings`, `${base}/secrets`]);
    for (const call of result.calls) {
      expect(call.options.redirect).toBe("error");
      expect(call.options.headers.Authorization).toBe(`Bearer ${editor}`);
    }
    expect(result.calls[0].options.body).toBeUndefined();
    expect(result.calls[1].options.method).toBe("PUT");
    expect(JSON.parse(result.calls[1].options.body)).toEqual({ name: "POSTMARK_DMARC_TOKEN", text: token, type: "secret_text" });
  });
  it.each([
    ["armed", [{ ...safeBindings[0], text: "true" }, safeBindings[1]]],
    ["collecting", [safeBindings[0], { ...safeBindings[1], text: "true" }]],
    ["missing flag", [safeBindings[0]]],
    ["duplicate flag", [...safeBindings, safeBindings[0]]],
    ["existing binding", [...safeBindings, { name: "POSTMARK_DMARC_TOKEN", type: "secret_text" }]]
  ])("rejects %s without a write", async (_label, bindings) => {
    const result = await run({ bindings });
    expect(result.exitCode).toBe(1);
    expect(result.calls).toHaveLength(1);
    expect(result.output).toEqual(["Guard provisioning stopped during guard check."]);
  });
  it.each([
    { CLOUDFLARE_ACCOUNT_ID: "bad" }, { GUARD_SETUP_EDITOR: "" }, { POSTMARK_DMARC_TOKEN: "" },
    { NODE_TLS_REJECT_UNAUTHORIZED: "0" }, { NODE_USE_ENV_PROXY: "1" }, { NODE_OPTIONS: "--use-env-proxy" }
  ])("rejects invalid credentials or unsafe transport before network access", async env => {
    const result = await run({ env });
    expect(result.exitCode).toBe(1);
    expect(result.calls).toHaveLength(0);
    expect(result.output.join()).not.toContain(token);
    expect(result.output.join()).not.toContain(editor);
  });
  it("fails closed on redirects and invalid success metadata", async () => {
    const redirect = await run({ responseOverrides: { redirected: true } });
    expect(redirect.exitCode).toBe(1);
    expect(redirect.calls).toHaveLength(1);
    const invalid = await run({ putResult: { name: "other", type: "secret_text" } });
    expect(invalid.exitCode).toBe(1);
    expect(invalid.output.join()).not.toContain(token);
  });
});
