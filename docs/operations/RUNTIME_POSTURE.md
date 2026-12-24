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

Five independent Workers run outside Pages. The [controller](../../workers/dmarc-guard/index.mjs) starts **disarmed**, with report collection and mail probes off. It observes six DNS signals through two resolvers every 15 minutes. Neither the GitHub monitor nor the owner dashboard can change policy. Keep the existing Postmark reporting address and all production mail routes intact.

### One-time controller provisioning

The owner authorized a single deployment of the existing Postmark credential to the private controller. The [manual workflow](../../.github/workflows/provision-guard.yml) runs only for the owner on protected `main`. It uses the environment secret directly with Cloudflare's Worker secrets API. It has no checkout, job inputs, repository permissions, DNS access or policy activation step. The weekly monitor remains read-only.

1. Check the reviewed revision, `postmark-monitor` branch restriction, target Worker, absence of the binding and both disabled guard flags. Pause other controller deployments until verification completes.
2. Use a temporary `GUARD_SETUP_EDITOR` environment secret with [Editor on the individual Worker](https://developers.cloudflare.com/workers/authorization/workers/) `portfolio-dmarc-guard` only. This grant also permits code changes. Keep its lifetime short and never use the Pages deployment key.
3. Dispatch once. Revoke the temporary token and remove its environment secret on success or failure. Check encrypted binding metadata independently. If the result is uncertain, reconcile before taking any further action. Remove the temporary workflow and its test after provisioning.
4. Verify the live collector separately while disarmed. Only the activation checks below can authorize enforcement.

### Provision and verify

1. Run `npm run test:observability`. Use `npx --no-install wrangler deploy --dry-run --config workers/dmarc-guard/wrangler.jsonc` and repeat with `delivery.jsonc`, `mailbox.jsonc`, `probes.jsonc` and `status.jsonc`. Supply the following bindings in private deployment copies. The checked-in configs omit account identifiers and secrets. Do not blindly redeploy defaults over an active controller.
2. Use separate D1 databases outside Contact and the lab. Apply [schema.sql](../../workers/dmarc-guard/schema.sql), [sensor.sql](../../workers/dmarc-guard/sensor.sql), [history.sql](../../workers/dmarc-guard/history.sql) and [automation.sql](../../workers/dmarc-guard/automation.sql) to `GUARD_DB`. Apply [delivery.sql](../../workers/dmarc-guard/delivery.sql) and [probes.sql](../../workers/dmarc-guard/probes.sql) to `EVIDENCE_DB`. Bind both to the controller. Restrict database writers. The other four Workers each need just one binding.
3. Bind `GUARD_DB` to [status](../../workers/dmarc-guard/status.mjs). Bind this Worker as `LAB_DMARC_GUARD` only on the production owner dashboard. It serves a single no-store summary up to 45 minutes old through a private service binding. Verify the owner view and denial to guests. Compare timestamps with the scheduled observations. Missing, stale or failed data must never appear healthy.
4. Bind `EVIDENCE_DB` to [mailbox](../../workers/dmarc-guard/mailbox.mjs), [delivery](../../workers/dmarc-guard/delivery.mjs) and [probes](../../workers/dmarc-guard/probes.mjs). Give each the exact bare production Resend sender as `GUARD_FROM`. Enable [Cloudflare routing on the dedicated subdomain](https://developers.cloudflare.com/email-service/configuration/subdomains/) and route only `dmarc-probe@check.nicolasmgioanni.dev` to the mailbox Worker. Do not add forwarding, a catch-all, an apex MX or personal inbox access. Check that subdomain's actual MX records, rule and incoming mail separately from zone-level readiness.
5. Keep preview URLs off and all Workers private except the signed delivery endpoint. Reserve the [free Resend webhook](https://resend.com/pricing) for `email.sent`, `email.delivered` and `email.bounced` at `POST /resend` on delivery only. Stop if an existing webhook would be displaced. Store its signing secret as `RESEND_WEBHOOK_SECRET` there. Verify [signature validation](https://resend.com/docs/webhooks/verify-webhooks-requests), event deduplication and retries. Never log payloads. Only digests, kinds, times and outcomes persist. Scheduled cleanup deletes delivery and probe records older than 24 days.
6. Give only probes the sending-only domain key `PROBE_RESEND_KEY` and set `PROBE_TO` to the exact address above. With owner approval enable `PROBES_ENABLED=true`. Three daily slots reuse the verification, receipt and owner templates with synthetic fields and an inert code. Explicit authentication failures can add at most two confirmation sends per UTC day. Budget for these alongside real mail. Verify all three signed delivery events and the receiving server's [authentication results](https://developers.cloudflare.com/email-service/api/route-emails/email-handler/). No message is forwarded or stored. A provider acceptance alone is insufficient.
7. Give only the controller `CF_ZONE_ID`, `CF_RECORD_ID`, `CF_DNS_TOKEN` and `POSTMARK_DMARC_TOKEN`. Pin the single existing TXT record for `_dmarc.mail.nicolasmgioanni.dev`. Use zone-limited DNS read for collection and replace it with [zone-limited DNS edit](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) with listing access only after review. Cloudflare authorization is broader than the code's one-record restriction. Use the registration token directly in encrypted settings. Never extract it from GitHub, reuse deployment credentials or put secrets in chat. Enable `GUARD_COLLECT=true` with `GUARD_ARMED=false` and check successful sweeps and real path counts.
8. Check the active versions, private bindings, three [cron schedules](https://developers.cloudflare.com/workers/configuration/cron-triggers/), CPU and [free account limits](https://developers.cloudflare.com/workers/platform/limits/). The controller caps combined D1 and network operations per invocation at 48. Report collection and policy checks use separate invocations. Timeouts, quota exhaustion or bad credentials can delay recovery. Inspect invocation failures independently.
9. Inventory every legitimate sender, check the current record and any children of the sending domain, verify real receipts, check operator recovery access and rehearse **both** exact restorations offline before activation. Record these independent checks using `GUARD_SENDERS_VERIFIED=true` and `GUARD_ROLLBACK_VERIFIED=v2` on the controller. Only then set `GUARD_ARMED=true`. Recheck the next scheduled status and rollback readiness. A disarmed controller performs **no rollback**.

### Evidence and policy changes

The [collector](../../workers/dmarc-guard/history.mjs) wakes at minutes 7, 22, 37 and 52 UTC, starts sweeps six hours apart and reads up to eight details per invocation. It keeps hashed report identities, intervals and classifications across [Postmark's retention window](https://postmarkapp.com/support/article/1088-dmarc-reporting-tool-faq). Failed sweeps, gaps over 24 hours, record changes and ambiguous data prevent credit. A partial sweep cannot authorize a promotion. Aggregate reports alone never prove a legitimate sender or trigger a downgrade.

The first armed run starts only from `none`. On Monday from 15:00 through 15:59 UTC, the two previous complete Monday–Sunday weeks must both fall under the unchanged record and continuous observation. Each week needs clean traffic-bearing report coverage and all three [independent receipts](../../workers/dmarc-guard/evidence.mjs). Receipts join a unique controlled challenge, signed delivery and matching Cloudflare DKIM, SPF and DMARC results within an hour. Each path must also have succeeded within 36 hours. Explicit DMARC failures, missing data, DNS disagreement, unverified safeguards or open incidents block advancement. Never insert synthetic evidence into production.

A D1 claim serializes changes. The [adapter](../../workers/dmarc-guard/dns.mjs) rechecks the record, applies a content-only update and checks the response and readback. Concurrent DNS edits are not atomic. Each step from none to quarantine or quarantine to reject starts a new evidence window. Do not rely on an explicit `sp=none` at a subdomain to exempt descendants under [RFC 9989](https://www.rfc-editor.org/rfc/rfc9989.html#section-4.7).

### Rollback and recovery

The controller checks every 15 minutes without requiring a working Postmark service for rollback. Two independent resolver observations 10–40 minutes apart must confirm loss of both DKIM and SPF with negative DNS authority evidence. Alternatively two distinct controlled sends at least ten minutes apart within an hour must have signed permanent DMARC rejections without contradictory delivery. An ordinary bounce, unknown sender or isolated report cannot roll back policy. For independently verified disruption a trusted operator may open a `guard_incidents` row with a unique opaque `id`, matching `policy` and `record_modified_at`, current `confirmed_at` in Unix milliseconds, `confirmation = operator_confirmed_delivery_disruption` and `open = 1`. Only matching incidents up to an hour old qualify.

Rollback restores the previous guard-owned step and locks further changes. For new promotions the guard saves the exact preceding TXT value privately. Protect this row as it contains the reporting address. For drift, a lock, an ambiguous write or a stale incident, stop automation and compare the provider audit log, live record, public DNS and D1. Restore the last safe record under operator control if necessary. Preserve history and never replay an uncertain PATCH. Verify propagation and investigate before restarting with fresh evidence. Disarming cannot restore an earlier policy. Caching, missing signals and recipient behavior can delay detection. Rejected mail cannot be recovered automatically.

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
