# Security Checklist

Use this checklist with [Contact System](CONTACT_SYSTEM.md), [Security](SECURITY.md), and [Deployment](../operations/DEPLOYMENT.md). Check source and generated artifacts for repository behavior. Check provider dashboards and controlled deployed requests for external behavior.

## Evidence and control status

- Label each control as repository-enforced, an external operator requirement, or live state unverified.
- Do not treat documentation, Wrangler variables, or unit tests as proof that secrets, DNS, WAF rules, sender verification, or delivery settings are active in production.
- Resolve prose conflicts against the current implementation and generated deployment files, then update the conflicting prose.
- Keep public Privacy and Security statements within behavior that source or deployed evidence can support.

## Runtime surface and routing

- Confirm core routes still use Next.js static export without route handlers, server actions, middleware, or runtime content fetches.
- Confirm `public/_routes.json` includes exactly `/api/contact/verify` and `/api/contact`, with no broader pattern.
- Confirm the exported `out/_routes.json` matches the reviewed source file.
- Confirm unauthenticated deployment smoke checks require a `405` JSON response from both Function paths.
- Document data, validation, retention, logging, abuse controls, and response behavior before adding or broadening an endpoint.

## Shared request envelope

- Accept only `POST` on both endpoints and include `Allow: POST` on `405` responses.
- Require base media type `application/json`; permit parameters only through the existing normalized media-type check.
- Enforce the 16,384-byte limit on both streamed request bodies before JSON parsing completes, including when `Content-Length` is absent or misleading.
- Require strict UTF-8 and valid JSON.
- Require an exact configured `Origin`; reject missing, `null`, malformed, non-HTTP(S), path-bearing, or unlisted origins.
- Fail configuration closed if any comma-separated origin or hostname entry is invalid.
- Keep errors generic and do not add CORS headers.
- Keep every Function response non-cacheable JSON with the handler-owned referrer and content-type-sniffing headers.

## Turnstile verification

- Prepare the widget with public `NEXT_PUBLIC_TURNSTILE_SITE_KEY`; never expose `TURNSTILE_SECRET_KEY` to the client.
- Keep action `portfolio_contact`, `execution: "render"`, `appearance: "always"`, explicit token handling, and a visible gate before contact fields.
- Create a fresh submission UUID before each new-message gate and pass it through Turnstile `cData`. Record the form-start time only when the verified form opens automatically or through Continue. Preserve it during any later ticket refresh for the same locked delivery.
- Accept a plain verification object with exactly `submissionId` and `turnstileToken`.
- Require a valid bounded UUID and a non-empty token of at most 2,048 characters without unsafe controls.
- Require a fresh single-use token for each new logical message.
- Generate a separate Siteverify operation UUID, use it as `idempotency_key`, and reuse it only for one bounded retry of the same token after a transient failure.
- Keep each Siteverify attempt within its 5-second timeout.
- Include `CF-Connecting-IP` as `remoteip` only after the existing length and control-character checks.
- Require an HTTP-success JSON response, `success: true`, action exactly `portfolio_contact`, an exact allowed hostname, and `cdata` exactly matching the submission UUID.
- Return `400 verification_failed` for invalid or duplicate challenges and successful-response contract mismatches. Return `503 verification_unavailable` after the bounded retry exhausts a transient failure or when Siteverify reports an integration fault.
- Fail closed on missing configuration, provider failure, timeout, invalid JSON, failed verification, action mismatch, hostname mismatch, or custom-data mismatch.
- Keep production and preview site keys, secrets, allowed hostnames, and allowed origins separated.

## Verification ticket

- Set `__Host-portfolio_contact_ticket` with `Path=/`, `Max-Age=1800`, `Secure`, `HttpOnly`, `SameSite=Strict`, and no `Domain` attribute.
- Store only version, submission UUID, issue time, and expiry time in the signed ticket. Store no contact fields.
- Derive the signing key from `TURNSTILE_SECRET_KEY` with the existing domain-separated HKDF-SHA-256 construction and sign with HMAC-SHA-256.
- Reject an absent or duplicate cookie name, oversized or non-canonical encoding, malformed payload, wrong signature size, invalid signature, wrong version, future issue time beyond allowance, altered lifetime, expiry, or UUID mismatch.
- Clear the ticket only after successful provider delivery. Retain a still-valid ticket after delivery failure for retry.
- Do not describe the ticket as encrypted, database-backed, revoked, or server-enforced single-use.

## Delivery schema and ordering

- Allow only `submissionId`, `firstName`, `lastName`, `email`, optional `phone`, `message`, `contactConsent`, `legalConsent`, `startedAt`, and `website`.
- Reject unknown keys, invalid types, unsafe control characters, excessive lengths, malformed email or phone values, and any acknowledgment other than boolean `true`.
- Require trimmed first and last names, an email with a valid local part and letter-only or supported Punycode final domain label, a message, both acknowledgments, a safe integer start time, and the required honeypot string. Preserve valid two-letter suffixes such as `.co`.
- Keep names at 80 characters each, email at 254, phone at 40 with 7 to 20 digits when non-empty, message at 500, and honeypot at 200.
- Preserve line-feed normalization for the message and the documented timing bounds: 1,200-millisecond minimum, 30-second future allowance, and two-hour maximum age.
- Preserve the actual handler order: honeypot and timing signals are evaluated while parsing the payload before ticket validation.
- Return silent `200 {"ok":true}` for a non-empty honeypot or completion under 1,200 milliseconds, with no Resend call.
- Require a valid ticket and matching submission UUID before normal provider delivery. Do not claim the ticket is checked before all field parsing.

## Inbox verification

- Require a valid Turnstile ticket before issuing or checking an email code. Check routing, a resend cooldown, and separate email, IP and environment budgets before sending.
- Generate eight cryptographically random digits, enforce expiry and bounded guesses, and atomically consume a correct code. Check a replaced code and concurrent attempts against the persisted challenge.
- Require mailbox proof for the same draft and destination before final delivery. Cover expired proof, a changed destination, direct delivery without proof, and locked retries after a ticket refresh.

## Client retry and email delivery

- Accept only the draft UUID and token in the Turnstile exchange. Limit the email-code operations to their discriminator, UUID, email address, and, on confirmation, eight ASCII digits.
- Keep the contact draft in React memory and use same-origin credentials for both requests.
- Keep fields unavailable until server verification succeeds. Preserve the brief automatic success transition and Continue fallback. Lock the reviewed payload, navigation, acknowledgments, and repeated Send actions during delivery.
- Require same-ticket retries to reuse the same UUID, start time, acknowledgment values, and byte-equivalent JSON body.
- On `verification_required`, preserve the draft and return to the visible gate. Preserve the original UUID, start time, acknowledgments, and locked payload after an ambiguous or partial delivery attempt. A successful refresh must return to locked review without auto-delivery.
- Allow a valid ticket to skip another Turnstile check only for a retry of the same locked delivery. Require a fresh token and draft identity for every new message.
- Return a distinct `request_expired` result after the two-hour form-age limit. Stop replaying the stale frozen body and require an explicit fresh-request action, new UUID, new gate, and new start time before rebuilding it.
- Validate the mail domain with bounded MX lookup, documented A/AAAA fallback, explicit null-MX rejection, and distinct invalid-versus-unavailable errors.
- Reserve no more than two slots per normalized-address HMAC during a rolling 24-hour window before provider delivery.
- Send the visitor confirmation first with `Idempotency-Key: portfolio-contact/visitor/<submissionId>`; only after acceptance send the owner notification with the corresponding `/owner/` key.
- Send the owner notification to the private configured recipient with only the validated visitor email as `reply_to`.
- Send the fixed-copy visitor confirmation to the validated visitor email with the fixed public reply-to; do not reflect submitted fields in its subject or bodies.
- Keep the sender and subject formats server-controlled, reject header controls in names and addresses, escape user-controlled HTML, and include plain-text alternatives.
- Treat provider timeout, network failure, and non-success status as generic `502 delivery_failed` without returning or logging provider details.

## Privacy, storage, and logging

- Keep the contact draft out of local storage and session storage.
- Keep raw contact details out of verification cookies, and send only the selected address and code in the corresponding mailbox operations.
- Store keyed digests and pseudonymous quota and challenge metadata in D1. Keep plaintext codes, contact fields, IPs, and message contents out of database rows and logs.
- Confirm expired rows are removed during reservation cleanup, same-ID retries require matching address and payload hashes, changed replay is rejected, and D1 failures fail closed.
- Account for Cloudflare, Turnstile, Resend, receiving mailboxes, and the visitor's mailbox as processors or retention locations outside the repository.
- Keep `TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`, and `CONTACT_RECIPIENT_EMAIL` server-only.
- Confirm the private recipient never appears in browser variables, generated content, build output, responses, analytics, or application logs.
- Do not log request bodies, contact fields, tokens, cookie contents, provider responses, message identifiers, recipient values, or credentials.
- If telemetry is added, limit it to coarse outcomes, bounded timings, and non-sensitive aggregates.

## Abuse controls and WAF

- Keep repository-enforced origin, body-size, schema, acknowledgment, honeypot, timing, Turnstile, ticket, and idempotency controls enabled.
- Keep the atomic D1 email, IP, and environment quotas and generic `429` response distinct from the external IP-based WAF control for both endpoints.
- Check [Free plan coverage and rollback](CONTACT_SYSTEM.md#free-plan-burst-protection) before configuring an external rate limit. Verify the exact paths, shared-IP threshold, timeout, action and available rule slot. Preserve existing rules.
- Treat live WAF state as unverified until checked in Cloudflare and through a controlled deployed test.
- Do not place an interactive Managed Challenge on either JSON endpoint.
- Do not promise a custom JSON rate-limit block response unless the active Cloudflare plan and selected action support it. Cloudflare documents that feature for Pro plans and higher, not as a Free-plan guarantee.
- Tune external thresholds only from non-sensitive aggregate evidence and keep the WAF rule as defense in depth.

## Static headers and Function headers

- Confirm the sealed `out/_headers` contains the release-generated route-specific CSP hashes and reviewed common header and cache rules; see [Security](SECURITY.md#response-headers-and-browser-policy).
- Keep the static CSP limited to reviewed origins and the Turnstile allowances needed in `script-src`, `connect-src`, and `frame-src`.
- Confirm static responses receive CSP, Permissions Policy, referrer policy, HSTS, content-type-sniffing, and framing protections. Check HSTS on the HTTPS `www` redirect itself before following it. A redirect generated at the edge can bypass Pages headers.
- Remember that Pages `_headers` rules do not apply to Function-generated responses.
- Confirm both handlers set `Cache-Control: no-store, max-age=0`, JSON content type, `Referrer-Policy: no-referrer`, and `X-Content-Type-Options: nosniff` themselves, alongside restrictive CSP, Permissions Policy, HSTS, and frame denial.

## Content, rendering, and URL safety

- Treat workbook and generated site content as public and untrusted input.
- Keep credentials, private contact values, and unpublished sensitive data out of content sources, generated JSON, and public assets.
- Render content-source text as escaped React text and do not add raw HTML or Markdown parsing.
- Keep general links limited to HTTP(S), valid `mailto:`, or safe root-relative paths, with stricter HTTPS rules where the schema requires them.
- Reject root-relative traversal and treat every accepted file under `public/` as publicly retrievable.
- Require `rel="noopener noreferrer"` for external links opened in a new tab.

## Environment and publication

- Keep the local environment file ignored and the tracked example placeholder-only.
- Expose only values deliberately named for the browser. No server secret may use a `NEXT_PUBLIC_` name.
- Keep GitHub Actions build inputs and upload credentials separate from Cloudflare Function bindings.
- Keep production and preview site keys, server secrets, hostnames, origins, provider keys, and recipient settings separate.
- Keep the pinned production and preview `CONTACT_RATE_LIMIT_DB` IDs distinct, reject missing or all-zero IDs, and apply tracked migrations before deploying each environment.
- Verify live encrypted bindings without printing their values. Do not infer them from `wrangler.jsonc`.
- Keep the build source as one anonymous HTTPS XLSX download without adding an OAuth grant, service account, or Google API credential.
- Verify artifact integrity metadata and active content-version evidence during deployment.
- Scan tracked files, reachable Git objects, generated output, and exported artifacts for secrets, non-public personal data, stale URLs, and unsafe configuration before publication.
- Treat history rewriting, force-pushing, and provider-side deletion as separate destructive operations that require explicit authorization and review.

## Dependencies and future endpoints

- Run `npm audit` and classify advisories as runtime, static-build, or development-tooling risk.
- Do not force major dependency upgrades without compatibility and artifact review.
- For every new endpoint, document and test methods, media types, schema, body and time limits, origins, authentication or verification, privacy, retention, logs, abuse controls, error responses, headers, and deployment checks.
- Update [Contact System](CONTACT_SYSTEM.md), [Security](SECURITY.md), and [Deployment](../operations/DEPLOYMENT.md) when the runtime or operator contract changes.
