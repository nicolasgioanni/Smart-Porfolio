// @vitest-environment node
import { readFile } from "node:fs/promises";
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
const feed = (job) => ({
  name: `SOC v1 ${job} ` + "${{ steps.observe.outputs.soc }}",
  if: "${{ always() && steps.observe.outputs.soc != '' }}",
  run: ":"
});

describe("portfolio health workflow", () => {
  it("has only the local-time schedules and manual trigger with read-only permission", () => {
    expect(Object.keys(workflow).sort()).toEqual(["jobs", "name", "on", "permissions"]);
    expect(workflow.on).toEqual({
      schedule: [
        { cron: "17 9 * * 1", timezone: "America/New_York" },
        { cron: "17 9 * * 0,2-6", timezone: "America/New_York" }
      ],
      workflow_dispatch: null
    });
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(Object.keys(workflow.jobs).sort()).toEqual(["postmark", "public"]);
  });
  it("isolates the public daily check and the Monday or manual credentialed check", () => {
    const { public: publicJob, postmark } = workflow.jobs;
    expect(publicJob).toEqual({
      if: `${guard}(github.event_name == 'schedule' || github.event_name == 'workflow_dispatch')`,
      "runs-on": "ubuntu-24.04",
      "timeout-minutes": 10,
      steps: [checkout, node, { name: "Observe public site and DNS", id: "observe", run: "node scripts/observability/run.mjs public" }, feed("public")]
    });
    expect(postmark).toEqual({
      if: `${guard}(github.event_name == 'workflow_dispatch' || (github.event_name == 'schedule' && github.event.schedule == '17 9 * * 1'))`,
      "runs-on": "ubuntu-24.04",
      "timeout-minutes": 10,
      environment: { name: "postmark-monitor", deployment: false },
      steps: [
        checkout,
        node,
        {
          name: "Observe Postmark DMARC",
          id: "observe",
          run: "node scripts/observability/run.mjs postmark",
          env: { POSTMARK_DMARC_TOKEN: "${{ secrets.POSTMARK_DMARC_TOKEN }}" }
        },
        feed("postmark")
      ]
    });
    expect(source.match(/secrets\./g)).toHaveLength(1);
  });
});
