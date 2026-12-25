// @vitest-environment node
import { readFile, readdir } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { parseWorkflowYaml } from "../ci/workflowYaml.mjs";

const source = await readFile(new URL("../../.github/workflows/observability.yml", import.meta.url), "utf8");
const workflow = parseWorkflowYaml(source);
const guard =
  "github.repository == 'nicolasgioanni/Smart-Porfolio' && toJSON(github.event.repository.private) == 'false' && github.ref == 'refs/heads/main' && ";
const checkout = { uses: "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1", with: { "persist-credentials": false } };
const node = {
  uses: "actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1",
  with: { "node-version": "22.23.3", "package-manager-cache": false }
};
const feed = {
  name: "SOC v1 public ${{ steps.observe.outputs.soc }}",
  if: "${{ always() && steps.observe.outputs.soc != '' }}",
  run: ":"
};

describe("portfolio health workflow", () => {
  it("runs only public checks daily and on demand, with read-only permission", () => {
    expect(Object.keys(workflow).sort()).toEqual(["jobs", "name", "on", "permissions"]);
    expect(workflow.on).toEqual({
      schedule: [{ cron: "17 9 * * *", timezone: "America/New_York" }],
      workflow_dispatch: null
    });
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(Object.keys(workflow.jobs)).toEqual(["public"]);
    expect(workflow.jobs.public).toEqual({
      if: `${guard}(github.event_name == 'schedule' || github.event_name == 'workflow_dispatch')`,
      "runs-on": "ubuntu-24.04",
      "timeout-minutes": 10,
      steps: [checkout, node, { name: "Observe public site and DNS", id: "observe", run: "node scripts/observability/run.mjs public" }, feed]
    });
    expect(source).not.toMatch(/secrets\b/i);
  });
  it("keeps the Postmark credential out of all Actions workflows", async () => {
    const workflows = new URL("../../.github/workflows/", import.meta.url);
    for (const file of await readdir(workflows)) {
      if (!/\.ya?ml$/i.test(file)) continue;
      const yaml = await readFile(new URL(file, workflows), "utf8");
      expect(yaml, file).not.toMatch(/POSTMARK_DMARC_TOKEN|postmark-monitor/i);
    }
  });
});
