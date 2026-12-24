# Security

The portfolio is a static-first site with a deliberately narrow dynamic boundary. Core pages are exported as static files. Cloudflare Pages invokes Functions only for the two contact endpoints listed in `public/_routes.json`.

This document separates controls that the repository enforces from controls that an operator must configure in external services. For the exact contact request and response contract, use [Contact System](CONTACT_SYSTEM.md). For environment activation and deployment checks, use [Deployment](../operations/DEPLOYMENT.md). Use [Security Checklist](SECURITY_CHECKLIST.md) when reviewing a change or release.

## Control status

| Status | Meaning |
| --- | --- |
| Repository-enforced | Source code, generated configuration, or tests implement the control in this repository. |
| External operator requirement | Cloudflare, Resend, DNS, mailbox, or account configuration must be set and checked outside the repository. |
| Live state unverified | Repository inspection cannot establish whether the external control is enabled or effective in the deployed environment. |

Documentation is not evidence that an external control is active. Treat the implementation and generated deployment files as authoritative for repository behavior, and verify external state in the relevant provider.

## Authoritative sources

| Concern | Source |
| --- | --- |
| Function route boundary | `public/_routes.json` |
| Static response headers | `public/_headers` |
| Contact public contract | `functions/_shared/contact.ts` |
| Contact request validation, tickets, provider calls, and Function headers | `functions/_shared/contact/` |
| Contact endpoint order and responses | `functions/api/contact/verify.ts`, `functions/api/contact.ts` |
| Browser request and retry behavior | `src/features/contact/components/ContactForm.tsx` |
| Turnstile widget configuration | `src/features/contact/components/TurnstileWidget.tsx` |
| Production and preview non-secret Function values | `wrangler.jsonc` |
| Contact-rate reservation schema | `migrations/` |
| Build-time public values and deployment flow | `.github/workflows/ci.yml` |
| Research media paths and PNG sanitation | `src/lib/content/validatePortfolioContent.ts`, `src/features/research/content/researchGraphicalAbstracts.ts`, `scripts/lib/pngMetadata.mjs` |
| Contact behavior reference | `docs/security/CONTACT_SYSTEM.md` |

## CSV parsing boundary

CSV content is untrusted build input. `csv-parse` must resolve to `7.0.2` or later to remediate [GHSA-8cw4-87c7-c6xx](https://github.com/advisories/GHSA-8cw4-87c7-c6xx). Local CSV headers also reject empty, duplicate, and prototype-sensitive names (`__proto__`, `constructor`, and `prototype`) before the parser creates row objects. Keep this validation at the parsing boundary as defense in depth; downstream content validation is not a substitute for safe object construction.

## Research media boundary

Canonical graphical abstracts must pass the same strict, root-relative `/images/research/` path guard during generated-content validation and direct presentation resolution. The guard rejects remote and protocol-relative URLs, traversal, repeated percent-encoded traversal, backslashes, null bytes, whitespace, query strings, fragments, and unsupported extensions. Curated fallback lookup accepts only own keys in the three-project registry; invalid or incomplete canonical input fails closed instead of falling back.

Self-hosted video, captions, and transcript paths use the same fixed-point decoded local-path guard with separate extension allowlists. `researchVideos.ts` accepts its curated fallback for the exact CytoCV project ID only when canonical content is absent, and it does not expose a video unless every companion accessibility resource passes that boundary. The video asset contract opens and stats before allocating, caps the MP4 at 16 MiB and each accessibility text asset at 64 KiB, detects growth or truncation during each bounded read, parses ISO MP4 box boundaries and expected track metadata in-process, and fails closed for malformed boundaries, excess boxes, or excessive required-box traversal—without a continuous-integration dependency on an externally installed media probe. Byte hashes, strict UTF-8 decoding, complete WebVTT consumption, and LF-only accessibility-file contracts make a silent replacement or line-ending rewrite visible in review. See [Research media](../content/RESEARCH_MEDIA.md) for the approved source statement and explicitly non-asserted license state.

Contributed PNG sanitation is a local publication tool, but its inputs remain untrusted. The CLI rejects files larger than 32 MiB from file metadata before reading. The parser independently caps input at 32 MiB, declared chunk data at 30 MiB, chunk count at 4,096, decoded image data at 64 MiB, each dimension at 16,384 pixels, and the canvas at 67,108,864 pixels. It requires nonzero dimensions, legal PNG color-type and bit-depth pairs, standard compression and filtering, supported noninterlaced or Adam7 scanlines, legal palette and critical-chunk ordering, a bounded valid zlib stream with exact filter-prefixed scanlines, consecutive nonempty image data, and a terminal `IEND`. Test-only limit overrides may lower protected ceilings but cannot raise or bypass them. Retained chunks remain byte-identical, and the sanitized output is parsed again before it can be written.
## Dependency maintenance

`package-lock.json` is the reviewed dependency graph, and CI installs it with `npm ci`. Run both `npm audit` and `npm audit --omit=dev` after a dependency change: the first covers the full quality-gate graph, while the second covers the deployed runtime graph.

`npm run audit:check` blocks every advisory unless its exact GHSA identifier has a current, reviewed exception in [`security/audit-exceptions.json`](../../security/audit-exceptions.json). The checked-in exception list is currently empty. If an exception is ever necessary, it must name the exact development-only locked package path, owner, expiry, exposure, and removal condition; it never permits production, static-build, or unlisted findings.

Dependabot proposes weekly version updates. Routine npm patches and GitHub Actions patches have separate groups. Next.js and its lint plugin retain a framework group, CodeQL init and analyze share a revision, and Terraform updates stay grouped by provider across the configured roots. Unrelated major upgrades receive individual review. These weekly groups apply to version updates. Security updates retain their existing cadence.

For an action update, verify the full SHA against the upstream release and update the reviewed workflow assertions alongside the affected references. For a pinned package, review the package and lockfile changes before updating its exact compatibility assertion. Compare every grouped replacement against the original proposals and confirm its required check before closing superseded PRs.

The maintained `typescript-eslint` `8.72.2` release still declares `@typescript-eslint/typescript-estree > minimatch` as `^10.2.2`, while `GHSA-g3hv-75wg-m249` affects that range. The lock therefore applies a single nested `minimatch` `11.0.12` override beneath `@typescript-eslint/typescript-estree`; it is compatible with the repository's Node 22 floor (Minimatch 11 requires Node 20 or 22+), and does not change other Minimatch consumers. Remove the override when TypeScript-ESLint declares a patched Minimatch range. Vitest `5.1.1` permits Vite 8, so the lock holds its Vite resolution at `8.2.6` to address `GHSA-p4f5-76q4-ffq7`. Remove that Vite override when Vitest's supported dependency graph itself cannot resolve a vulnerable Vite release. Direct `parse5` is pinned to `8.1.1` for `GHSA-wp8c-jm64-5g84`, and the lock resolves `semver` to `7.8.6` for `GHSA-rfgr-cjwv-66j6`. The lock also scopes `glob` 14.0.6 to archiver-utils and `cross-spawn` 7.1.1 to ESLint for the glob and Windows command-injection advisories. Remove these overrides when their upstream dependency ranges resolve patched versions.

ExcelJS remains exactly `4.4.0` because no newer release is available. Its two scoped overrides select `uuid` 11.1.1 and `unzipper` 0.12.5 for the UUID and archive advisories. Check their resolved versions with `npm ls exceljs uuid unzipper` and the locked audit.

GHSA-w5hq-g745-h8pq concerns caller-buffer behavior in UUID v3, v5, and v6. The package-contract test establishes the required resolved version. The real XLSX data-bar test calls ExcelJS's UUID v4 extension path, verifies the generated identifier is serialized into worksheet XML, and verifies that ExcelJS restores the identical identifier on read. That test proves ExcelJS compatibility and serialization for the override; it does not by itself exercise or prove the advisory's v3/v5/v6 caller-buffer remediation. Re-evaluate and remove the narrow override when upgrading ExcelJS.

## CI security admission and scanners

The CI workflow admits an event before checking out code or reading protected content inputs. It accepts only the exact `nicolasgioanni/Smart-Porfolio` repository, a `ci.yml` workflow reference bound to the triggering event ref, and an exact workflow SHA for trusted branch, scheduled, and manual revisions. Pushes must target `main` or `develop`; pull requests must target one of those branches; scheduled and manual runs must use `ci.yml` from `refs/heads/main`. Scheduled and manual candidates are pinned to the triggering `github.sha`, then a credential-free freshness check rejects protected inputs for a revision that is no longer the branch head.

`resolve-candidate` and `prepare-content` produce one immutable candidate and accepted snapshot. Full plans restore the snapshot for quality, complete unit/integration, browser, sealed-package, and export/runtime checks. `security-tools`, `history-secrets`, `workflow-security`, `dependency-audit`, `codeql`, and `infrastructure` run without workbook or Cloudflare credentials even when source content is unchanged; `dependency-review` is a pull-request-only source check. `verify` requires the exact independent source and application receipts before it can authorize deployment.

`security-tools` runs pinned actionlint. `history-secrets` scans the checked-out candidate’s complete Git ancestry using pinned Gitleaks, `workflow-security` scans workflow semantics using pinned Zizmor, and `dependency-audit` evaluates the locked dependency graph. Each job runs independently and fails closed. The shared scanner wrapper keeps detailed reports in private temporary files and emits redacted status and counts. `codeql` runs JavaScript/TypeScript `security-extended` analysis in `build-mode: none`; its local SARIF gate rejects malformed output, missing analyzed rules, scanner errors, and every finding. Detailed SARIF is not uploaded. For full plans, `build-and-package` separately scans the exact sealed release with pinned Gitleaks before its receipt and release upload; `verify` requires the receipt bound to that sealed manifest. Pull requests also run dependency review. See [scanner governance](SCANNER_GOVERNANCE.md) for ownership and exception handling. Local coverage does not prove a hosted run passed.

The independent `infrastructure` source job runs checksum-pinned Terraform and OPA against every module and state root with backends disabled and mocked provider inputs. Its receipt is required by `verify`, including unchanged schedules. These source checks do not activate infrastructure or establish live posture; no environment setting or provider mutation is activated by this path. See [Terraform ownership preparation](../infrastructure/TERRAFORM_OWNERSHIP.md).

## Threat model

Assume that a visitor can bypass all browser controls, construct arbitrary requests, replay cookies, alter JSON, omit headers, and send traffic directly to a Function. Also assume that public static files, browser bundles, repository contents, response headers, and client-visible environment values can be inspected.

Primary risks are:

- disclosure of credentials, the private contact destination, or other non-public data;
- automated form abuse, unsolicited delivery, and provider-cost exhaustion;
- header injection, malformed input, oversized bodies, or unsafe rendered content;
- cross-origin submission and misuse of a verification result for another submission;
- duplicate or uncertain email delivery during retries;
- a deployment or external-service configuration that differs from repository assumptions;
- expansion of the runtime surface without equivalent validation, privacy, and abuse controls.

Client validation, disabled controls, consent state, and a successful widget animation improve usability but are never the server security boundary.

## Trust boundaries

### Public static surface

The Next.js application exports static HTML, JavaScript, CSS, images, and public generated content. Core pages do not require a runtime Next.js server, database, user authentication, or runtime spreadsheet request. Every file emitted under `out/` is public.

The build downloads one anonymous HTTPS XLSX source, validates it, and turns it into public generated content. Treat that workbook as untrusted public input. The generator applies a 5 MiB compressed-download limit, archive entry and streamed decoded-byte limits, then namespace-aware XML and worksheet expansion limits before ExcelJS materializes it. Workbook parsing runs in a fixed child with no inherited credential environment variables, a 512 MiB V8 heap, a 15-second deadline, bounded pipes and redacted errors. This is not an operating-system filesystem or network sandbox, and the heap cap is not a total process-memory limit. Worksheet, row, field, and URL checks follow before static rendering. Spreadsheet text renders as ordinary React text. Do not add raw HTML or `dangerouslySetInnerHTML` for content-source text.

### Build and deployment boundary

Build-time inputs and deploy credentials belong in GitHub Actions configuration, not browser code. `PORTFOLIO_WORKBOOK_URL` is an anonymous read-only source URL stored as an Actions secret for runner-log masking. The Pages direct-upload credential is also an Actions secret. Neither value is a Cloudflare Function binding.

Generated JSON is a build input. The exported artifact and its integrity metadata are deployment outputs, not private storage. Review all build inputs as public-safe before publication.

### Contact boundary

`public/_routes.json` contains exactly:

```json
{
  "version": 1,
  "include": ["/api/contact/verify", "/api/contact"],
  "exclude": []
}
```

No other route invokes a Pages Function. The verification endpoint exchanges a validated Turnstile result for a signed ticket. It also issues and checks email codes. The delivery endpoint requires the contact payload, a valid ticket, and proof for the destination mailbox. See [Contact System](CONTACT_SYSTEM.md) for the complete sequence, schemas, status codes, and timing rules.

After the upfront gate, `Send verification code` on the contact-details step requests an eight-digit code. The verification handler checks the ticket, validates the email domain, and enforces send quotas before calling Resend. The server consumes a correct code once, limits wrong attempts, and checks mailbox proof independently on final submission. A successful check establishes that someone with the draft could read the code sent to that address. Shared and forwarded inboxes can also receive it.

### External providers

Cloudflare Pages, D1, and Turnstile process request, pseudonymous quota, and verification data. DNS resolution processes the domain portion of a submitted address. Resend and downstream mail systems process the delivered messages and delivery metadata. Provider-side authentication, retention, logging, sender-domain verification, quotas, and abuse controls exist outside this repository and require separate review.

## Repository-enforced contact controls

Both handlers:

- accept only `POST` and return `405` with `Allow: POST` for other methods;
- require the base media type `application/json`, while accepting media-type parameters;
- require an exact configured `Origin` equal to the request URL origin and do not implement wildcard CORS;
- limit the streamed body to 16,384 bytes before JSON parsing completes;
- require strict UTF-8 and valid JSON;
- reject invalid configuration instead of falling back to permissive values;
- return generic JSON responses with non-cacheable Function headers.

The initial Turnstile request to `POST /api/contact/verify` accepts exactly `submissionId` and `turnstileToken`. Before contact fields are rendered, the browser presents a visible Turnstile gate and supplies the same submission UUID as `cData`. The handler generates a separate Siteverify operation UUID, sends it as the provider idempotency key, and reuses it only for one bounded retry of the same token after a transient failure. Each attempt has a 5-second timeout. `CF-Connecting-IP` is included only after bounded control-character validation. A ticket is issued only for `success: true`, action exactly `portfolio_contact`, a configured hostname that matches the request URL, and returned `cdata` exactly matching the submission UUID. Invalid or duplicate challenges return `400 verification_failed`; exhausted transient failures and provider integration faults return `503 verification_unavailable`. Successful server verification enables Continue and opens the form after a brief 500-millisecond success state unless the visitor continues sooner.

`POST /api/contact` allows only its documented fields, rejects unknown keys and unsafe values, requires both acknowledgments to be boolean `true`, limits the message to 500 characters, and validates the names, email, optional phone, timing fields, and submission UUID. The hidden honeypot and minimum-completion check are evaluated during payload parsing, before ticket validation. A non-empty honeypot or completion under 1,200 milliseconds returns a silent generic success without calling DNS, D1, or Resend. This order avoids making the low-cost bot signals an oracle. The browser records the form-start time when the verified form opens, so time at the gate does not satisfy the completion threshold. Final delivery requires a valid Turnstile ticket, a mailbox proof for the exact destination and submission, a routable domain, and a D1 delivery reservation.

The server bounds reads to 15 seconds, verification operations to 25 seconds, and delivery to 40 seconds. Browser requests have independent deadlines. A 16 KiB inbound-body rejection or read deadline starts cancellation without waiting for cleanup to settle. Its bounded outbound work covers Siteverify, mail-domain DNS queries, and each Resend request. Fixed provider requests reject redirects; the 5-second Siteverify and 3-second DNS deadlines include their capped JSON-body reads (16 KiB and 64 KiB respectively). Platform limits still apply.

## Shared provider transport and registered email endings

Shared provider transport uses Workers-supported manual redirect handling and rejects every 3xx response without following its destination or forwarding secrets, authorization headers, or contact bodies. Timeouts, response-size limits, cancellation, and bounded retries remain in force. The PR gate executes this contract in local workerd with provider fixtures; Node fetch mocks alone cannot validate Workers request-option support.

Both browser and server email validation use the reviewed, checked-in complete IANA suffix snapshot, including supported Punycode endings. The explicit bounded updater and dataset version are documented in [Contact System](CONTACT_SYSTEM.md#registered-email-endings). Builds and browser validation do not depend on live IANA availability. Registered endings do not establish mailbox ownership or classify spam; DNS routing, Turnstile, tickets, quotas, and delivery checks remain authoritative.

## Verification ticket

A successful verification sets `__Host-portfolio_contact_ticket` with `Path=/`, `Max-Age=1800`, `Secure`, `HttpOnly`, `SameSite=Strict`, and no `Domain` attribute. The ticket is host-only and available to the Functions through the browser's same-origin credentials mode.

The signed payload contains only version `1`, the submission UUID, issue time, and expiry time. It contains no contact fields. It is signed, not encrypted. The signing key is derived from `TURNSTILE_SECRET_KEY` with domain-separated HKDF-SHA-256 and used for HMAC-SHA-256.

The delivery handler rejects missing, duplicated, oversized, malformed, non-canonical, incorrectly signed, wrongly versioned, future-issued, lifetime-altered, expired, or submission-mismatched tickets. Successful delivery clears the cookie. A provider failure retains the still-valid cookie so the same delivery can be retried. If the ticket expires, the browser returns to the visible gate. For an ambiguous or partial provider attempt, a successful refresh keeps the original submission UUID, start time, acknowledgment values, and byte-equivalent payload, returns to locked review, and never starts delivery automatically.

There is no server-side ticket database, consumed-ticket record, or revocation list. D1 uses the UUID for the mailbox challenge, proof, quota and same-payload retries. It records neither ticket consumption nor final mail delivery. Ticket lifetime, exact origin, submission binding, the locked client retry body, and provider idempotency reduce replay and duplicate-delivery risk. They do not make the ticket a database-backed single-use credential. Rotating the Turnstile secret invalidates outstanding tickets and changes the separately derived address, IP, payload, and delivery-configuration HMAC keys.

## Mail-domain and quota controls

After payload and ticket validation, bounded DNS MX lookup checks the submitted email domain. A domain with no MX result may use the documented A/AAAA fallback, while an explicit null MX is rejected. DNS failure, a deadline, or an oversized response is separated from an unroutable result so a resolver outage produces a retryable service error rather than incorrectly labeling the address invalid. This is domain-route validation, not proof that a mailbox exists or is controlled by the submitter.

The delivery handler atomically reserves under rolling limits of two per normalized email per 24 hours, ten per canonical IP per hour, and 100 per environment per 24 hours. It trusts only a valid `CF-Connecting-IP` supplied by Cloudflare; missing or invalid IP fails closed. Separate HKDF-derived HMAC keys pseudonymize the email, canonical IP, normalized payload, and delivery configuration. D1 stores these opaque fingerprints, the submission UUID, renderer version, and reservation and expiry times, never the raw IP or contact fields. Existing rows with unknown IP remain in the global and email counts. Expired rows are removed during reservation cleanup.

An identical same-ID retry retains the original timestamp and IP accounting even from a changed valid IP and consumes no new quota; changed payload, configuration, or renderer identity is rejected. A reservation remains after provider failure. Exhausted budgets return generic `429` with `Retry-After` at the latest required release, capped at 86,400 seconds. Missing or invalid quota evidence and D1 failures fail closed. Production and preview have separate databases; the environment-wide cap is shared among visitors.

The delivery handler sends the visitor confirmation through Resend first with `Idempotency-Key: portfolio-contact/visitor/<submissionId>`. Only after that request is accepted does it send the owner notification with `Idempotency-Key: portfolio-contact/owner/<submissionId>`. The browser locks the reviewed payload during delivery and rejects repeated Send actions. A `verification_required` response preserves the draft and returns to the visible gate before another delivery attempt. After an ambiguous or partial delivery failure, the browser preserves the same UUID, original start time, consent values, and byte-equivalent JSON body through any ticket refresh. If the owner request fails, repeating the accepted visitor request returns its idempotent result before the owner request is retried. After success, the browser clears the draft and verification state and shows a standalone completion view. Selecting <em>Send another message</em> creates a new draft identity and gate; a new start time is recorded only when its verified form opens.

Every new logical message requires a fresh, single-use Turnstile token. A still-valid 30-minute ticket skips repeated Turnstile verification only for the same locked delivery retry. It cannot authorize a new outbound message.

The owner notification goes to the private configured destination and uses the validated visitor email as `reply_to`. The visitor confirmation goes to the validated visitor email and uses the fixed public reply-to. Both messages use a fixed configured sender and server-controlled subjects. The visitor subject and bodies contain fixed copy without submitted fields. Owner values are validated, escaped in HTML, and included in plain text.

Of the owner notification address headers, the visitor controls only the validated `reply_to` value. Validated contact fields populate the message body, and the already control-character-checked names populate a server-defined subject format. The sender, private destination, subject format, and remaining message headers are controlled by server code and configuration. A provider timeout, network error, or non-success response becomes generic `502 delivery_failed`. Provider response bodies and message identifiers are not parsed, logged, or returned by the handlers.

Resend requires an identical payload when the same key is reused. Provider API acceptance does not establish mailbox ownership or final delivery, and a receiving system may later reject or bounce a message. Provider behavior and retention windows remain external dependencies. See [Resend idempotency keys](https://resend.com/docs/dashboard/emails/idempotency-keys).

## Privacy, storage, and logging

Draft fields stay in browser memory. Email verification sends the address and subsequently the code to the verification endpoint. The browser sends the rest of the contact fields on final submission. The ticket contains only the UUID and timing metadata.

Full contact submissions are not stored in a first-party database. The D1 binding stores pseudonymous challenge records with keyed digests, attempt counts, and timestamps. Delivery reservations store the opaque submission UUID, keyed normalized-email and canonical-IP hashes, opaque keyed payload and configuration fingerprints, renderer version, and reservation and expiry times for quota and retry enforcement. An expired row no longer counts and is removed by later reservation cleanup, although physical cleanup and provider backups remain subject to platform behavior. Full contact details are sent to Resend and the owner mail system only after normal validation and reservation. The visitor confirmation uses fixed copy without the submitted details, while the supplied email address routes it to the visitor mail system. Cloudflare may process network metadata, the Turnstile token, and the optional connecting IP supplied to Siteverify; DNS infrastructure processes the mail domain. Provider and mailbox retention remains governed outside this repository.

The two Function handlers emit one [bounded completion event](CONTACT_SYSTEM.md#privacy-storage-and-logging) per request. Never log bodies, contact fields, IPs, tokens, cookie contents, provider responses, recipient values, error strings or credentials. The [scheduled monitor](../operations/RUNTIME_POSTURE.md#scheduled-health-checks) publishes only fixed check labels, outcomes, timing and coarse policy progress. Treat aggregate reports as untrusted input. Keep the subscription token separate from application and deployment secrets.

The separate [delivery monitor](../operations/RUNTIME_POSTURE.md#private-dmarc-guard) verifies signed Resend events before parsing. The monitoring database stores digests, timestamps, message categories and outcomes. Scheduled cleanup removes records older than 24 days. Keep raw headers, subjects, recipients and error details out of storage and logs. The controller alone needs DNS access. Keep the saved DNS record, including its reporting address, out of dashboard responses.

The private recipient is a server-only encrypted binding. It is not returned in endpoint responses or compiled into the browser. The configured sender and public reply-to are intentionally public identities and must not be confused with the private destination.

The direct email link bypasses the Function-specific verification, ticket, validation, and delivery path. Messages sent through that link are handled directly by the visitor's and recipient's mail systems.

## Abuse protection and rate limiting

### Enforced in the repository

- exact Function route allowlisting;
- POST-only JSON handlers;
- exact-origin checks;
- streaming body-size, strict UTF-8, JSON, and schema validation;
- required acknowledgments and bounded field grammar;
- honeypot and timing signals;
- fresh server-side Turnstile verification for each new logical message with exact action, hostname, and submission custom data;
- one bounded same-operation retry for transient Siteverify failure;
- a short-lived, signed, submission-bound ticket;
- bounded mail-domain DNS validation;
- atomic keyed email and IP rolling quotas plus a shared environment-wide D1 quota;
- locked same-payload retries and separate provider idempotency keys;
- generic, non-cacheable Function responses.

### Required external configuration

The repository-enforced delivery quotas include email, IP, and an environment-wide budget; aliases and shared IPs remain abuse and availability considerations. An operator must also configure and maintain a Cloudflare WAF rate-limiting rule for both exact paths, normally counted by source IP:

```text
http.request.uri.path in {"/api/contact/verify" "/api/contact"}
```

The [Free plan profile and operating procedure](CONTACT_SYSTEM.md#free-plan-burst-protection) cover the shared rule and rollback. Repository validation cannot verify live configuration or effectiveness. Check those values in Cloudflare and through a controlled deployed test. A WAF rule is defense in depth and does not replace the application controls above.

Do not place an interactive Managed Challenge on either JSON endpoint. It would return an HTML challenge to a client that expects JSON and would add a second gate after the visible browser Turnstile check.

Cloudflare documents custom JSON rate-limit block responses as a Pro-plan-or-higher feature. If the API contract requires a JSON edge response, confirm that the active plan and selected action support it. Do not describe a custom JSON block body as a Free-plan guarantee. See [Cloudflare rate-limit custom responses](https://developers.cloudflare.com/waf/rate-limiting-rules/create-zone-dashboard/#configure-a-custom-response-for-blocked-requests).

## Response headers and browser policy

`public/_headers` adds the following protections to static Pages responses:

- a Content Security Policy with `default-src 'self'`, no objects, no framing, and same-origin form actions;
- the minimum `challenges.cloudflare.com` script, frame, and connection allowances used by Turnstile;
- disabled camera, geolocation, microphone, payment, and USB permissions;
- `Referrer-Policy: strict-origin-when-cross-origin`;
- one-year HSTS;
- content-type sniffing protection and `X-Frame-Options: DENY`.

The exported application currently needs inline script and style allowances. Do not broaden third-party origins without review. Prefer nonce or hash based policies if a future delivery architecture can provide per-response CSP values.

Cloudflare Pages does not apply `_headers` rules to Function-generated responses. Both contact handlers therefore set their own `Cache-Control: no-store, max-age=0`, JSON content type, `Referrer-Policy: no-referrer`, and `X-Content-Type-Options: nosniff`. They do not currently add the static CSP, Permissions Policy, HSTS, or framing headers.

## URL and rendering rules

Accepted general content URLs are HTTPS, HTTP, valid `mailto:` links, or safe root-relative paths. Root-relative paths must reject traversal segments. Recommendation source and professional-profile links have stricter HTTPS requirements. Every accepted root-relative file under `public/` remains publicly retrievable.

External links opened in a new tab must include `rel="noopener noreferrer"`. Content-source text must remain escaped React text. An optional validated inline recommendation link may be composed from ordinary text nodes and one HTTPS anchor; do not parse content-source HTML or Markdown and do not auto-link arbitrary text.

## Environment separation

Only `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is read by browser application code. It is public by design. CI maps the preview repository variable into that application variable for `develop`; the application does not read the preview variable name directly. Pull-request builds receive neither deployment key, and preview does not fall back to production.

Server-only values belong in Cloudflare Pages encrypted secrets:

- `TURNSTILE_SECRET_KEY`;
- `RESEND_API_KEY`;
- `CONTACT_RECIPIENT_EMAIL`.

Reviewed non-secret Function values belong in the correct `wrangler.jsonc` environment:

- `TURNSTILE_ALLOWED_HOSTNAMES`;
- `CONTACT_ALLOWED_ORIGINS`;
- `CONTACT_FROM_EMAIL`;
- `CONTACT_REPLY_TO_EMAIL`.

The `CONTACT_RATE_LIMIT_DB` D1 binding is also environment-specific reviewed configuration. Production and preview use distinct pinned database IDs, and both must have the tracked migrations applied before their Pages deployment. Missing, all-zero, and shared IDs remain non-deployable invalid states.

Production and preview use separate exact hostnames, origins, and appropriate credentials. The tracked local example contains placeholders only. The ignored local environment file does not cross into GitHub Actions or Cloudflare automatically. Follow [Local development](../development/LOCAL_DEVELOPMENT.md#complete-contact-flow-development) and do not use production credentials locally.

Repository configuration can prove the intended non-secret values, but not the presence, correctness, or separation of live encrypted secrets. Verify those bindings in each Cloudflare environment without printing their values.

## Deployment security

Every production artifact must contain the exact `_routes.json` and release-generated `_headers` files admitted by sealed artifact checks. Deployment smoke testing sends unauthenticated `GET` requests to both Function paths and requires `405` JSON responses. On identity-only hosts it also requires `403` for empty POSTs with both the host’s own Origin and a spoofed canonical Origin. This establishes that both routes are deployed and reject the wrong method and those unauthorized POSTs.

The smoke test does not establish successful POST handling, exact-origin behavior, live Turnstile validation, ticket cookie acceptance, D1 migration state, DNS behavior, WAF state, Resend delivery, sender-domain verification, recipient correctness, or mailbox receipt. Those items require controlled deployed checks. See [Deployment](../operations/DEPLOYMENT.md) for the activation sequence.

Before publishing a build or changing repository visibility, scan tracked files, reachable Git objects, generated content, and exported artifacts for credentials, non-public contact data, unpublished assets, oversized artifacts, and unsafe configuration. Commit author and committer metadata is part of repository history. History rewriting and force-pushing are destructive operations that require separate authorization and review.

## Dependency review

Run:

```powershell
npm audit
npm audit --omit=dev
```

Review the full graph for static-build and development-tooling risk, then use the production-only result for deployable runtime exposure. Resolve advisories in the Next.js runtime and its matching ESLint plugin before release; record any separately scheduled exception with its package, affected path, remediation owner, and target branch. Do not run forced major upgrades without reviewing compatibility and generated artifact changes.

## Adding or changing an endpoint

Before broadening the runtime surface:

1. Document the route, methods, media types, schema, body limits, trust boundaries, retention, logging, abuse cases, and failure contract.
2. Add the narrow route to `public/_routes.json` intentionally and verify the exported file.
3. Enforce server-side validation independently of the browser.
4. Set Function response headers explicitly.
5. Define secret ownership and environment separation.
6. Define repository-enforced and external rate-limit controls separately.
7. Add unit, integration, deployment-smoke, and controlled live checks appropriate to the risk.
8. Update [Contact System](CONTACT_SYSTEM.md), [Deployment](../operations/DEPLOYMENT.md), and [Security Checklist](SECURITY_CHECKLIST.md) where applicable.

Manual external readback and private evidence handling are described in [Runtime posture](../operations/RUNTIME_POSTURE.md). Runtime responses, checked-in configuration, and independently inspected provider controls are distinct evidence.
