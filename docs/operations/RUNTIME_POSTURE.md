# Runtime posture and monitoring

## Scheduled health checks

[Portfolio health](../../.github/workflows/observability.yml) runs from `main` in the public upstream repository. Check the [run summaries](https://github.com/nicolasgioanni/Smart-Porfolio/actions/workflows/observability.yml) for outcomes and timing. Each day at 9:17 a.m. New York time GitHub schedules the public probes. On Mondays a separate job checks [Postmark Free DMARC](https://dmarc.postmarkapp.com/api/). Manual dispatch runs both jobs. [Schedules can be delayed](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule). Verify the last successful run before relying on a quiet dashboard.

The workflow uses standard Ubuntu [public-repository runners](https://docs.github.com/en/billing/concepts/product-billing/github-actions), read-only repository access and pinned actions. It runs Node built-ins without installing packages, uploading artifacts, using an inbox, calling CircleCI or deploying. It has no Cloudflare credentials. Job logs and summaries are public and follow repository retention. They contain check labels, status, probe timing and coarse review progress. Keep report IDs, raw responses, sender details, mail volume, recipient addresses, tokens, DNS values and error text out of output.

The [portfolio panel](https://lab.nicolasmgioanni.dev/dashboard) reads two summary lines from the [public GitHub Actions jobs API](https://docs.github.com/en/rest/actions/workflow-jobs). The values appear in step names and contain only a subset of the existing public summary.

| Job | Step name | Interpretation |
| --- | --- | --- |
| `public` | `SOC v1 public <passed> <failed> <unavailable>` | The three counts total 81 in version 1. |
| `postmark` | `SOC v1 postmark <policy> <status> <cleanWeeks>` | Policy is `none`, `quarantine`, `reject` or `unavailable`. Status is `unconfigured`, `unavailable`, `insufficient`, `investigate` or `review`. Clean weeks range from 0 to 2. |

The reporting step also runs after a failed check. Check the job outcome and timestamp before displaying a result. Missing markers indicate unavailable data. After deploying a new version, manually dispatch the workflow on `main` to populate both panels. These summaries cannot authorize a DNS change or a release.

| System | Where to look | What to do |
| --- | --- | --- |
| Website | Public job or `npm run health:public` | Check the failing route, HTML type and security headers. HEAD timing measures one network request. Browser rendering and accessibility are tested separately in CI. |
| Deployment | Public job and [deployment checks](DEPLOYMENT.md#exact-automated-smoke-scope) | Compare production identity across the apex and Pages alias. Check preview independently. Investigate drift against the accepted release before taking action. |
| Contact | Public job and [Pages Function logs](https://developers.cloudflare.com/pages/functions/debugging-and-logging/) | GET and HEAD should return 405 with POST allowed. Stream `contact_request_complete` events for coarse stage and latency during diagnosis. A 405 is expected for these probes. |
| Turnstile, D1 and Resend | [Contact troubleshooting](OPERATIONS.md#failure-triage) and provider dashboards | A final stage helps narrow the cause. Check provider counters for errors and throttling. A mail API acceptance cannot establish inbox delivery. |
| DNS and mail | Public DNS findings and the Monday job | Compare Cloudflare and Google answers for sender authentication, reporting authorization and mail routing. Keep enforcement on hold if the resolvers disagree. |
| Build, dependencies and releases | CI job logs, timing summary, security receipts and [verification rules](../quality/CI_CONTRACTS.md#candidate-and-execution-plan) | Use the named failure or missing output to locate the producer. Health summaries cannot substitute for evidence in the release gate. |

Pages streams diagnostic events live. There is no persistent application log store or hidden visitor tracking. Raw provider logs can contain private request metadata. Never forward an unfiltered stream or include one in a public issue. Review the [Contact event contract](../security/CONTACT_SYSTEM.md#privacy-storage-and-logging) before adding a field.

### Activate the weekly review

1. In the upstream repository create a dedicated `postmark-monitor` [environment](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments). Select deployment branches and tags and allow only the `main` branch, with no tag rules. Verify that restriction before adding any credential. The workflow uses environment secrets without creating a deployment.
2. Enter the **private DMARC API token** from the free Postmark registration as the environment secret `POSTMARK_DMARC_TOKEN`. Do not use a repository secret, an email sending key or the public reporting address. The underlying token can change the subscription. The reader confines it to fixed HTTPS GET requests at the Postmark DMARC API. Never paste it into chat, a command, a file in this repository or a job input.
3. Once the workflow is on `main`, manually run **Portfolio health** and inspect both job summaries. Confirm a valid subscription result before retiring an older schedule. The public job runs independently even when reporting is unavailable. Use GitHub Actions notification settings for failure alerts. No new email service is configured.
4. To suspend collection, disable this workflow and remove the environment secret. Rotate a compromised token in Postmark and update every authorized secret store that uses it. Disabling the checks leaves the DNS policy and Postmark subscription intact.

### Interpret mail evidence

The weekly job checks the subscription domain and reporting address against DNS, then reads bounded report pages and details for the two most recent completed Monday–Sunday UTC windows. It ignores provider-supplied pagination URLs. A calendar week needs observed traffic and complete interval coverage. The expected sender uses Resend DKIM for `mail.nicolasmgioanni.dev` and SPF for `send.mail.nicolasmgioanni.dev`. Forwarding can disturb SPF, so investigate the actual delivery path before interpreting a failure. [Free history and report size limits](https://postmarkapp.com/support/article/1087-dmarc-faq#limitations) can leave evidence incomplete.

| Result | Operator response |
| --- | --- |
| Unconfigured or unavailable | Check DNS, the environment restriction, token and subscription. The job fails without exposing the response. |
| Investigate | The job fails. Check unexpected sources, alignment failures and dispositions against trusted sending records. Separate genuinely spoofed traffic from legitimate senders. |
| Hold | The review ran but evidence was insufficient. Keep the current policy. No traffic, incomplete periods or duplicate data cannot establish readiness. |
| Review | Two aggregate windows look clean. Confirm the policy in force throughout both windows and actual verification, receipt and owner-notification paths independently. |

The JSON summaries cannot establish the historical policy or every legitimate sender. [Aggregate reports can be forged](https://www.rfc-editor.org/rfc/rfc9990.html#section-8.2). Keep `p=none` until all legitimate sources pass DMARC with aligned DKIM. Without a separately authorized guard, review each change manually. Require two fresh complete weeks at each stage, preserve reporting, relaxed alignment, TTL and child-domain policy, and check the result on authoritative servers and independent resolvers. The monitor cannot write DNS or send test messages.

## Private DMARC guard

The [Worker](../../workers/dmarc-guard/index.mjs) has one scheduled entry point and no HTTP handler. The default state is **disarmed**. Every 15 minutes it checks six public DNS signals at two resolvers and logs only the mode, policy, result and pass count. No API credentials are needed. The SOC panel reports GitHub observations, not the guard's activation, eligibility or incident state.

### Provision and verify

1. Run `npm run test:observability` and `npx --no-install wrangler deploy --dry-run --config workers/dmarc-guard/wrangler.jsonc` with the locked dependencies. The [standalone config](../../workers/dmarc-guard/wrangler.jsonc) does not deploy with Pages. It intentionally omits private bindings. Use Cloudflare's dashboard or a private copy with the reviewed binding, never a blind deploy over an armed Worker.
2. Use a dedicated D1 database. Apply [schema.sql](../../workers/dmarc-guard/schema.sql) and [sensor.sql](../../workers/dmarc-guard/sensor.sql) there, never to Contact or the lab. Bind it only in production as `GUARD_DB`. Restrict database writers to trusted operators. Keep production and preview URLs disabled, with no routes, webhooks, build connections or inherited preview secrets.
3. For dashboard deployment, build a single ES module using `npx --no-install esbuild workers/dmarc-guard/index.mjs --bundle --format=esm --platform=browser --target=es2022 --minify`. Compare the editor contents with that output before deployment. Use the checked-in compatibility date and `*/15 * * * *` UTC schedule. Enable status logs without invocation detail. Validate the active version, both disabled URLs, binding, trigger and a real `disarmed: true` run with six passes. Inspect [cron propagation](https://developers.cloudflare.com/workers/configuration/cron-triggers/) and [free limits](https://developers.cloudflare.com/workers/platform/limits/) before enabling. The armed handler caps outbound and D1 operations at 48 total, including at most 18 Postmark requests. Too much data, a CPU limit or a provider timeout can prevent progress. Check failed invocations separately.
4. Before activation, independently inventory every sender, verify all three real mail paths, check provider permissions and rollback access, and obtain authorization for the exact scope. Use separate Worker secrets for `CF_ZONE_ID`, `CF_RECORD_ID`, `CF_DNS_TOKEN` and `POSTMARK_DMARC_TOKEN`. Pin the exact existing TXT record for `_dmarc.mail.nicolasmgioanni.dev`. A [zone-scoped DNS edit token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) must also allow listing records. Cloudflare grants broader zone access than the one-record check in code. Do not reuse deployment credentials, expose tokens in chat or export a GitHub secret. Keep the Postmark token out of the lab. Set `GUARD_ARMED` to the exact string `true` only after these checks. Missing or false is observation only, including **no rollback**.

### Evidence and policy changes

The first armed run initializes only from `none`. Inspect the sole row of `guard_state` for the current policy, `modified_at` and phase. A trusted operator must verify each week's real verification, sender receipt and owner notification against independent delivery evidence. Check aligned DKIM with the expected Resend selector and confirm all legitimate sources are accounted for. Do not infer message type or selector from aggregate reports. No inbox access or test sends are required by the guard.

Store one private `guard_receipts` row per verified kind per UTC week. Use the matching `record_modified_at` and `policy`, Monday 00:00 UTC `week_start`, `kind` of `verification`, `receipt` or `owner`, and the actual in-week evidence time as `verified_at`. All times are Unix milliseconds. Do not enter raw headers, addresses, tokens, messages, test data or guessed dates. No automated producer of these attestations is installed. Treat a missing path, a changed sender inventory or uncertainty as a hold.

On Mondays during 15:00–15:59 UTC, promotion requires both complete preceding weeks under the current record, six matching attestations, two clean traffic-bearing Postmark weeks, healthy DNS on both resolvers and no open incident. A D1 claim rechecks evidence and serializes competing runs. The guard can advance only one step, from none to quarantine or quarantine to reject. The new timestamp restarts the evidence window. A missing child policy becomes explicit `sp=none` to avoid extending enforcement to children. The adapter re-reads immediately before the content-only update and checks the provider's response and readback. DNS reads and writes are not atomic. Avoid other edits during an armed run.

### Rollback and recovery

Each armed run can undo one guard-owned step without Postmark. Two observations 10–40 minutes apart must show both sender DKIM and SPF missing at both resolvers, with matching negative answers and SOA evidence. Cached responses can delay detection. One failed lookup, a single missing record, aggregate failures and unknown traffic cannot trigger a downgrade. For a separately verified legitimate delivery disruption, a trusted operator can insert an open `guard_incidents` row with a unique opaque `id`, matching `policy` and `record_modified_at`, current `confirmed_at`, `confirmation = operator_confirmed_delivery_disruption` and `open = 1`. Only matching confirmations up to one hour old qualify. The guard cannot detect every delivery failure or recover a message already rejected.

After rollback the guard locks. A failed or ambiguous write can leave a persistent claim. On `drift`, `locked`, `error`, a stale incident or a stuck claim, stop automation and compare the provider audit log, actual record, public answers and D1 state. If delivery is affected, restore the last known safe policy under operator control, preserve reporting and verify DNS propagation. Never replay an uncertain PATCH or erase the claim to retry. Preserve incident history and require fresh review and evidence before resuming. Disarming stops future actions and does not restore a previously published policy.

## Private operator checks

`npm run posture:check` is a separate, manual, read-only observation. The scheduled monitor reuses its public site validators. Only the manual command checks GitHub governance and supports private evidence files. The command observes the production apex, production Pages root, stable develop preview alias, canonical `www` redirect and exact GitHub repository and governance endpoints. It makes bounded GET or HEAD requests, never follows redirects, reads at most 128 KiB per response and applies an eight-second deadline to the entire request including its body. Metadata reads use no-cache headers and unique queries.

From a trusted local checkout with Node 22, run:

```sh
npm run posture:check
npm run posture:check -- --expected-commit <40-character-lowercase-sha>
```

The optional expected SHA applies to all three content identities, so compare targets separately in the private evidence when their expected revisions differ. Each target's public schema and cache policy, static headers, and both contact Function GET and HEAD responses are checked separately. A successful Function method check requires 405 and `Allow: POST` for each method; the static and Function CSPs have distinct expectations. A preview returning public HTTP 200 records accessibility, not a breach or an adopted access-control requirement. Any missing or malformed response is unavailable; a failed expected check is fail. Either produces a nonzero exit. A passing response is only a point-in-time observation, not an endorsement of all CSP directives, all routes, live account settings, or future behavior.

For authenticated GitHub ruleset bypass and classic main-protection readback, provide an operator-owned, fine-grained `GH_TOKEN` with repository administration read permission, only on a trusted local machine. Never use credentials from an untrusted pull request. The command refuses a token when `CI` or `GITHUB_ACTIONS` is set, sends it only to the three fixed `api.github.com` paths, and never follows redirects. Without sufficient access, bypass and classic protection report unavailable, not pass. Repository metadata and the active exact-ref ruleset are observed separately from classic main's required pull-request policy, strict `verify` check from Actions app 15368, admin enforcement, deletion and force-push settings. A passing ruleset does not establish its bypass list unless the authenticated repository response reports admin permission and the ruleset response includes the bypass list. This is a bounded read, not proof of every GitHub setting or environment approval.

Console output contains check names, statuses, and counts only. To retain bounded raw response headers and bodies, create an operator-owned private directory outside every Git worktree, and choose a new absolute file path:

```sh
mkdir -m 700 /absolute/private/posture-evidence
npm run posture:check -- --evidence /absolute/private/posture-evidence/observation.json
```

The existing directory must be owned by the operator with mode 0700, have no symlink components, and lie outside a Git worktree; the output is exclusively created with mode 0600. Protect and eventually remove this artifact through local operator practice: it can contain provider response text, CSP hashes, and private GitHub metadata. It is never written by default. Results intentionally suppress remote errors and raw response content on the console. Do not paste evidence or credentials into issues, PRs, logs, or chat.

## Reconciliation after observation

A historical observation found the stable develop preview behind production. Compare a fresh private observation with the trusted branch revision, reviewed release artifact and CI run; determine whether the preview is deliberately stale before planning a separately authorized deployment. Inspect redirect behavior at the provider and verify it again after any separately approved configuration change. Do not infer the deployed state from checked-in headers alone.

Recheck GitHub governance, repository security features, and environment settings through appropriately scoped read-only operator access; a source fixture does not establish live enforcement. Retain detailed account observations and any pending configuration decisions privately outside Git worktrees. Decide any activation or changes separately with the repository owner. Inspect Cloudflare account, WAF, project, secret, and access-control posture through an authorized operator session and record only necessary private evidence. The Terraform ownership preparation remains inactive; neither this tool nor source configuration proves adoption. Future private-preview access needs its own design, prerequisites, authorization, and verification; this observation does not create such a requirement or activate it.
