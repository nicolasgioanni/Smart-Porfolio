# Contact System

The Contact route is a statically exported page with two narrowly routed Cloudflare Pages Functions. A visible Turnstile gate must succeed before contact fields are shown. Successful verification creates a short-lived signed ticket, then an emailed code verifies access to the destination inbox. Delivery requires both checks for the same draft.

Use this guide for the complete request contract and trust boundary. See [Security](SECURITY.md) for the broader threat model, [Deployment](../operations/DEPLOYMENT.md) for production setup, and [Local development](../development/LOCAL_DEVELOPMENT.md#complete-contact-flow-development) for local Pages Function testing.

## Source of truth

The files in this table define the implemented request contract. Cloudflare secrets, Turnstile widgets, D1 bindings, DNS results, WAF rules, and Resend acceptance remain operator-managed or provider-observed state. [Implementation inventory](../architecture/IMPLEMENTATION_INVENTORY.md) defines the evidence boundary; do not infer live readiness solely from a local test or tracked configuration.

| Concern | Authoritative source |
| --- | --- |
| Static Contact route and metadata | `src/app/contact/page.tsx` |
| Wizard state, requests, retries, and acknowledgments | `src/features/contact/components/ContactForm.tsx` |
| Browser field validation | `src/features/contact/components/contactFormValidation.ts` |
| Turnstile widget options | `src/features/contact/components/TurnstileWidget.tsx` |
| Notification portal and independent lifetimes | `src/features/contact/components/ContactNotifications.tsx`, `src/features/contact/components/useContactNotifications.ts` |
| Shared email validator and registered suffix snapshot | `src/lib/contact/validation.ts`, `src/lib/contact/ianaTlds.ts` |
| Shared public contact contract | `functions/_shared/contact.ts` |
| Request, provider, persistence, ticket, and delivery modules | `functions/_shared/contact/` |
| Verification handler | `functions/api/contact/verify.ts` |
| Delivery handler | `functions/api/contact.ts` |
| Function route allowlist | `public/_routes.json` |
| Static response headers | `public/_headers` and `scripts/release/csp.mjs` |
| Function JSON response headers | `functions/_shared/contact/request.ts` |
| Production and preview non-secret values | `wrangler.jsonc` |
| Contact-rate reservation schema | `migrations/` |
| Build-time site-key selection | `.github/workflows/ci.yml` |

Implementation and configuration are authoritative when prose differs from the current code.

## Request lifecycle

```mermaid
sequenceDiagram
    actor Visitor
    participant Browser
    participant Verify as /api/contact/verify
    participant Turnstile as Cloudflare Turnstile
    participant Deliver as /api/contact
    participant DNS as DNS resolver
    participant D1 as Cloudflare D1
    participant Resend

    Browser->>Turnstile: Render challenge with submission UUID as cData
    Turnstile-->>Browser: Display visible security gate
    Browser-->>Visitor: Show security gate
    Visitor->>Browser: Complete challenge
    Turnstile-->>Browser: Fresh token
    Browser->>Verify: POST token and submission UUID
    Verify->>Turnstile: Validate token with operation UUID and optional IP
    Turnstile-->>Verify: Verification result
    opt Transient provider failure
        Verify->>Turnstile: Retry same token and operation UUID once
        Turnstile-->>Verify: Verification result
    end
    Verify->>Verify: Require success, action, hostname, and matching cdata
    Verify-->>Browser: 200 and signed HttpOnly ticket cookie
    Browser-->>Visitor: Show success and enable Continue
    Browser->>Browser: After 500 ms or Continue, start form timing
    Visitor->>Browser: Enter names, email and optional phone
    Browser->>Verify: Request email code with UUID, email and ticket
    Verify->>DNS: Check mail routing
    Verify->>D1: Reserve a rate-limited challenge
    Verify->>Resend: Send the code to this mailbox
    Visitor->>Browser: Enter eight digits from the email
    Browser->>Verify: Submit code, UUID, email and ticket
    Verify->>D1: Check and consume the challenge atomically
    Verify-->>Browser: Set HttpOnly mailbox proof
    Visitor->>Browser: Enter message, review, acknowledge twice and select Send
    Browser->>Browser: Lock reviewed payload
    Browser->>Deliver: POST contact JSON with same UUID and both cookies
    Deliver->>Deliver: Validate body, timing, ticket and mailbox proof
    Deliver->>DNS: Validate mail-domain routing
    DNS-->>Deliver: MX or address-routing result
    Deliver->>D1: Reserve email, IP, and environment quota atomically
    D1-->>Deliver: New or same-ID reservation
    Deliver->>Resend: Idempotent visitor confirmation
    Resend-->>Deliver: Accepted
    Deliver->>Resend: Idempotent owner notification
    Resend-->>Deliver: Accepted
    Deliver-->>Browser: 200 and clear both cookies, or retryable failure
```

Both endpoints use `credentials: "same-origin"` for the host-only verification cookies. The upfront Turnstile exchange contains only the token and submission UUID. The email-code operations transmit the email address before final submission.

## Client experience

### Route and upfront verification

`/contact` is static HTML with a hydrated client form. Its metadata is `noindex, follow`. The route reads `NEXT_PUBLIC_TURNSTILE_SITE_KEY` at build time. When the selected build has no site key, the gate is unavailable and contact fields remain closed.

The explicit Turnstile widget uses:

- action `portfolio_contact`;
- appearance `always`;
- execution `render`;
- the current submission UUID as `cData`;
- normal sizing (300 by 65 pixels), or compact sizing (150 by 140 pixels) below 300 pixels of available width;
- light widget styling only for the Light site theme, and dark styling for My mode and Dark;
- manual token refresh and retry behavior so the client controls recovery;
- no hidden Turnstile response field because the token is sent in explicit JSON.

The widget script loads from Cloudflare after hydration and renders a visible gate before contact fields. Expiry, timeout, widget, script, and unsupported-browser callbacks clear the token and fail closed. A valid client token does not open the form by itself: `/api/contact/verify` must accept it and set the signed ticket. After server success, the same visible provider widget remains mounted during the 500-millisecond transition so its native completion state can remain visible; its callbacks no longer alter the consumed token. Success enables Continue and starts the transition to the form; the visitor can activate Continue sooner. Failed or expired challenges remain at the gate for an explicit retry.

Each new logical draft receives a cryptographically random submission UUID before the gate. The UUID binds Turnstile custom data, the signed ticket, the reviewed payload, the D1 retry identity, and Resend idempotency keys. When the widget supplies a fresh token, the browser posts only that UUID and token to `/api/contact/verify`. The browser records the form-start time when the form opens automatically or through Continue, so time spent at the gate is not counted as form completion. A later ticket refresh for the same locked delivery preserves the original UUID and form-start time, then returns to locked review without starting delivery.

The verification well persists through loading, token confirmation, success, failure, expiry, and retry. A CSS container query reserves the documented widget height plus status and recovery rows. The full available content width chooses native normal or compact rendering before verification; the fixed native host is centered inside that measuring width. Provider removal or shrinking never moves the heading, gate actions, email alternative, or card boundary at a given viewport. Theme and width changes recreate the widget before verification when needed. During the 500-millisecond server-verified hold, a retained normal widget scales down within its presentation box if the available width falls below 300 pixels, without rerendering the provider. Later form steps may fit their content. See [Cloudflare widget sizing](https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/widget-configurations/).

### Five wizard steps

The progress UI uses steps `1` through `5`:

1. Enter required first and last names.
2. Enter an email address and optional phone number. `Send verification code` requests a code; `Enter code` resumes an outstanding challenge for the same address, `View verification status` returns to the code screen during a rate-limit cooldown when no send was confirmed, and `Continue` advances when that address is already verified.
3. Enter the eight digits from the verification email, displayed as `1234-5678`. Resend is available subject to server limits.
4. Write a message of up to 500 characters.
5. Review the request and accept both required acknowledgments.

The first acknowledgment links to the [Contact & Communication Terms](../../src/app/contact-terms/page.tsx) and permits the inquiry-related email confirmation and replies, plus a manual call or text only when a phone number is supplied. The second covers the Terms, Privacy Notice, legitimate-inquiry confirmation, and prohibited-material restrictions. The message is limited to 500 characters. Send request remains disabled until both values are true.

The implementation facts behind those terms are deliberately narrow: the visitor receipt is an automated Resend delivery, while any follow-up call or text is personally handled; the two booleans are validated per request, and no historical policy-version audit record is persisted. The notice reflects FTC guidance on [commercial-email compliance](https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business) and [recognizing and reporting spam texts](https://consumer.ftc.gov/articles/how-recognize-and-report-spam-text-messages) without treating a generic inquiry as categorically exempt from communications law.

Returning from code entry retains the outstanding challenge for the unchanged address, including after the resend cooldown, until its conservative ten-minute client deadline. An explicit resend requests a new code; changing the address, verification, or starting a new request clears the remembered challenge. A failed or uncertain send follows the response-specific recovery path, and the endpoint remains authoritative for code expiry, attempts, and rate limits. Name and contact-details fields submit on Enter; the message textarea keeps its normal newline behavior.

Draft contact values live only in React state. The contact form does not read or write local storage or session storage. The hidden `website` field is a honeypot. A direct `mailto:` link remains available when the form or delivery service cannot be used.

Successful delivery replaces the wizard with a standalone completion view. Its <em>Send another message</em> action creates a fresh draft identity and returns to a new gate. Form timing begins only when that gate succeeds and the form opens.

### Submission and retry states

The browser validates and trims the visible fields, freezes the reviewed payload during delivery, and sends the final JSON to `/api/contact` only after `/api/contact/verify` succeeds. It does not send the Turnstile token to the delivery endpoint.

After verification, each forward, Review, or Back action keeps exactly one data-entry step in the form. The incoming body fades and rises by 8 pixels while a bounded measured frame interpolates only the step-content height, carrying the normal-flow email fallback and card boundary. Temporary clipping is released after the transition, interruption, resize, document hiding, or unmount. The Turnstile gate remains outside this frame so its reserved verification geometry and provider lifecycle stay stable. Reduced-motion and unsupported-animation paths apply the new step immediately.

The review Back button, repeat Send actions, and acknowledgment controls are locked while delivery is active. A pre-delivery correction or service result can unlock the form because no email-provider request was made. After a provider or delivery-network failure makes the outcome ambiguous or partial, the browser keeps the reviewed payload locked for safe retry. It preserves the original submission UUID, `startedAt` value, acknowledgments, and byte-equivalent JSON payload. This matches Resend's requirement that a repeated idempotency key use the same request payload.

Client behavior depends on the response:

| Result | Client behavior |
| --- | --- |
| Initial verification succeeds | Retain the UUID, show a brief success state, enable Continue, and open the form after 500 milliseconds or sooner if Continue is activated. |
| Challenge is invalid, expires, or cannot complete | Reset or recreate the visible gate and require an explicit retry. If this is a ticket refresh, preserve the reviewed fields. |
| Verification is transiently unavailable after its bounded retry | Preserve any existing draft, remain at the gate, and show a retryable service notice. No delivery request starts. |
| Delivery returns `verification_required` before any ambiguous or partial delivery | Preserve the draft, return to the gate with the same UUID, and require fresh verification before another delivery attempt. |
| Delivery returns `verification_required` after an ambiguous or partial delivery | Keep the reviewed payload locked and preserve the original UUID and `startedAt`. A fresh token refreshes only the ticket and returns to locked review without auto-delivery. A later explicit retry reuses the UUID so both Resend idempotency keys and the request body remain unchanged. |
| Delivery returns `request_expired` after the two-hour draft limit | Keep the reviewed values visible but stop retrying the stale frozen body. An explicit fresh-request action creates a new UUID, requires a new gate, records a new start time, and rebuilds the payload only after verification. If an earlier attempt was ambiguous, warn that it may have partially delivered before the visitor chooses to start over. |
| Code send is throttled or its outcome is uncertain | Keep code entry available in case a message already arrived. Rate limits include a retry interval that continues counting on the details step; returning to the code screen during that interval does not send again. |
| Code is wrong, expired, or already used | Keep the code step open for another attempt or a fresh code. |
| Delivery returns `email_verification_required` | Keep the reviewed request locked and ask for fresh inbox proof. Confirmation returns to review for an explicit retry. |
| Delivery returns `invalid_email` | Return to the editable details step and show the red correction notice. No quota slot or email is created. |
| Delivery returns HTTP `429` | Retain the draft and show retry guidance. Keep the original payload locked if a previous attempt may have reached the provider. Only the visitor can resubmit. |
| DNS validation is temporarily unavailable | Keep the form editable and show a red retry notice. No quota slot or email is created. |
| Configuration or quota storage is unavailable | Show a red service failure notice and fail closed without email delivery. |
| Provider or delivery network failure | Stay on the locked review step and allow a same-payload retry with the current ticket and UUID. |
| Delivery succeeds | Clear the draft and verification state, then show the standalone completion view and a green notification including the submitted email address. Create a fresh identity and gate only after the visitor selects <em>Send another message</em>. |

### Contact notifications

Contact outcome notifications render through a body portal at the viewport top center, above navigation and below modal dialogs (z-index 90). Safe-area spacing, responsive side margins, a 680-pixel maximum width, and viewport-bounded scrolling keep the stack independent of page layout and scrolling.

At most three cards remain active, newest foremost with 10-pixel peeks beneath it. A fourth replaces the oldest. Repeating an active message moves it foremost and refreshes its existing 30-second lifetime. Each card has its own remaining time; all clocks pause during hover, keyboard focus, touch-expanded reading, and document hiding, then resume the remaining time. Hover, focus, or tapping a peek expands the cards into readable rows. Pointer/focus departure, outside tapping, Escape, and the explicit collapse control close the expansion. Every card uses an accessible GlassIconButton X with transparent resting surface/border and shared hover/focus treatment.

Verification errors and unavailability, ticket and request expiry, server email-domain rejection, rate limits, DNS/service problems, delivery/network failures, and submission success use this stack. Errors stay red and successes green in every theme. New errors announce assertively; successes politely. Arrival never steals focus. Hidden cards are inert, and dismissing or evicting a focused card restores useful focus. Completion focuses its heading. Field errors stay beside inputs and progress stays inside the form. Dismissal or expiry changes only notification state: recovery controls, locked retries, and the completion screen remain available. See [Accessibility](../design/ACCESSIBILITY.md#contact-form) and [Animation](../design/ANIMATION_GUIDELINES.md#contact-notifications).

### Registered email endings

The shared boolean validator delegates to a reason-bearing validator for field feedback. On blur and submission, unregistered endings such as .con and .gomm show “Check the email domain ending for a typo.” beside the email field, with red treatment, repeatable shake, and first-invalid-field focus. The server enforces the same rule before provider calls. Registered endings include .com, .gov, .org, .edu, .co, .dev, and supported Punycode endings. This checks suffix registration, not mailbox ownership or spam classification. Send still performs the existing DNS mail-routing check.

The complete checked-in snapshot contains 1,438 entries from [IANA](https://data.iana.org/TLD/tlds-alpha-by-domain.txt), version 2026091200. Update explicitly with `npm run update:contact-tlds`, review the generated source/version diff, and run the contact validation tests. The updater accepts only the fixed HTTPS source, rejects redirects, limits the download to 128 KiB and ten seconds, and rejects malformed, incomplete, duplicated, or unsorted entries before replacing the snapshot. Builds, tests, and browsers never fetch IANA; no new endpoint or browser DNS lookup exists.

## Endpoint contract

Both handlers use the same request envelope rules:

- HTTP method must be `POST`. Other methods return `405` and `Allow: POST`.
- Required environment configuration is checked immediately after the method, before origin, media-type, or body validation.
- The media type, after removing parameters and normalizing case, must be `application/json`.
- The `Origin` header is mandatory. Its normalized value must be configured and exactly equal the normalized target origin of the request URL. Missing, `null`, malformed, unlisted, or target-mismatched origins are rejected. No wildcard and no CORS response are implemented.
- Both handlers enforce a 16,384-byte limit from `Content-Length` when present and from the bytes actually streamed. This happens before JSON parsing completes.
- The byte stream must be valid UTF-8 and valid JSON.
- A configured allowlist is valid only when every comma-separated entry is valid. One malformed origin or hostname makes the corresponding configuration check fail closed.

`/api/contact/verify` has a 25-second server operation deadline; `/api/contact` has a 40-second server operation deadline. Each includes the 15-second request-body read deadline and all later local work. The browser separately aborts verification after 30 seconds and delivery after 45 seconds. Reservation fingerprint/key derivation and the D1 batch each have a three-second deadline, further bounded by the remaining delivery deadline. A body that crosses the 16 KiB input limit or a read deadline begins stream cancellation without waiting for cleanup to settle.

Deadline expiry prevents the handler from starting a later stage, but cannot prove that a provider accepted no request after a request was already started. Browser aborts likewise stop the browser from waiting; they do not revoke work already received by a Function or provider. An uncertain delivery remains a locked, idempotent retry rather than a no-send guarantee. Cloudflare platform limits still apply.

### `POST /api/contact/verify`

All contact providers share `transport.ts`. It uses `redirect: "manual"` and rejects every 300–399 response, cancelling its body without following Location. Workers rejects `redirect: "error"` before sending the request; that mode previously made a passed widget appear to lose verification when the server attempted Siteverify. Manual mode preserves credentials at the original fixed destination while retaining response-size limits, deadlines, late-response cleanup, and provider-specific bounded retries. See [Cloudflare Request guidance](https://developers.cloudflare.com/workers/runtime-apis/request/).

The upfront Turnstile exchange accepts a plain object with exactly these two keys:

| Field | Requirement |
| --- | --- |
| `submissionId` | Trimmed UUID with a supported UUID version and standard variant. |
| `turnstileToken` | Trimmed, non-empty string of at most 2,048 characters without unsafe control characters. |

The handler checks required Turnstile configuration before origin, media-type, and body validation. It sends the token as JSON to `https://challenges.cloudflare.com/turnstile/v0/siteverify` with:

- the server-only secret;
- the token;
- a separate Siteverify operation UUID as `idempotency_key`;
- `CF-Connecting-IP` as `remoteip` only when the header is non-empty, at most 64 characters, and free of unsafe control characters.

Each Siteverify attempt has a 5-second deadline beginning before the request and covering response headers plus streamed JSON parsing. The JSON response is limited to 16 KiB, and the fixed provider request rejects redirects before its secret-bearing body can be forwarded. A network failure, deadline, HTTP `408`, HTTP `429`, HTTP `5xx`, provider `internal-error`, oversized or malformed JSON, or malformed provider response receives one bounded retry of the same token with the same operation UUID. The operation UUID is scoped to that verification operation and is not the submission identity. It is never reused for a new token. Provider configuration, request-contract, and unknown structured errors fail as unavailable without retrying an error that requires operator correction.

A ticket is issued only when the provider response is successful, parses as JSON, contains `success: true`, contains action exactly `portfolio_contact`, reports the request hostname (case-insensitive) on the configured allowlist, and returns `cdata` exactly matching the submitted UUID. An invalid or duplicate challenge, or a successful response with an action, hostname, or custom-data mismatch, returns `400 verification_failed`. Exhausted transient failures and provider integration faults return `503 verification_unavailable`. The repository does not inspect `challenge_ts`.

The handler checks the request hostname against the allowlist before calling Siteverify. A token issued for a different allowed host cannot open this form. [Cloudflare documents a five-minute token lifetime and eventual reuse detection](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/). Keep the separate D1 checks for code consumption, request limits and delivery retries.

#### Email code operations

The same endpoint accepts two additional strict JSON shapes. Both require the Turnstile ticket and its matching submission UUID.

| Operation | Required fields besides `operation` | Result |
| --- | --- | --- |
| `send_email_code` | `submissionId`, `email` | Requires a valid Cloudflare client IP before checking mail routing and a separate D1 send budget, then emails a single-use code. |
| `verify_email_code` | `submissionId`, `email`, `code` (a string of eight ASCII digits) | Checks expiry, destination, remaining attempts, and the keyed code digest. Success consumes the code and sets an HttpOnly mailbox-proof cookie. |

Codes expire after ten minutes. Three wrong guesses exhaust a challenge. A successful check consumes it even when confirmation requests arrive concurrently. An admitted resend for the same draft replaces the previous challenge and invalidates any earlier proof for that draft. If a response is lost, the visitor can request a fresh code after the cooldown.

Code issuance has a separate D1 budget. Each normalized address may receive one send per minute and five per rolling 24 hours. Each canonical IP may trigger ten sends per hour, and each environment allows 100 per rolling 24 hours. The atomic reservation precedes the mail-provider call and remains counted if that call fails or its outcome is uncertain. A rejected send returns `429 rate_limited` with `Retry-After`. The quota key folds case across the address. Proof binding preserves the mailbox local part, including case and tags, and folds case only in the domain.

Successful confirmation issues a random 256-bit proof in `__Host-portfolio_contact_email_proof`, with `Path=/`, `Secure`, `HttpOnly`, `SameSite=Strict`, and a two-hour lifetime. D1 stores its keyed digest bound to the submission UUID and mailbox. Refreshing the Turnstile ticket preserves an existing valid mailbox proof. Final delivery clears both browser cookies. The same verified draft and locked payload can retry an uncertain provider outcome using the original delivery idempotency keys. Concurrent requests can still reach the provider. [Resend deduplicates requests by key for 24 hours](https://resend.com/docs/dashboard/emails/idempotency-keys). Local tests check the keys, request bodies and D1 accounting independently of provider delivery.

The verification email uses the visitor receipt’s layout, includes a plain-text version and tells an unintended recipient they can ignore it. The server returns only the result of the operation. Names, phone numbers, messages, and acknowledgment fields are first transmitted on final submission.

### `POST /api/contact`

The delivery handler allows only the following keys. Unknown keys are rejected. The client always sends every key; the server permits `phone` to be omitted and normalizes it to an empty string.

| Field | Server requirement |
| --- | --- |
| `submissionId` | Required trimmed UUID matching the signed ticket. |
| `firstName` | Required trimmed text, at most 80 characters. |
| `lastName` | Required trimmed text, at most 80 characters. |
| `email` | Required trimmed address, at most 254 characters. It must have one `@`, a valid local part of at most 64 characters, a dot-bearing DNS-style domain, and a registered IANA final label containing 2 to 63 ASCII letters or valid supported Punycode. Two-letter suffixes such as `.co` remain valid. After ticket validation, the domain must also advertise a usable mail route through MX or the documented A/AAAA fallback. |
| `phone` | Optional string, trimmed, at most 40 characters. A non-empty value may use the supported international-friendly character set and must contain 7 to 20 digits. |
| `message` | Required text, normalized to line-feed newlines, trimmed, and at most 500 characters. |
| `contactConsent` | Must be boolean `true`. |
| `legalConsent` | Must be boolean `true`. |
| `startedAt` | Required safe integer timestamp in milliseconds. |
| `website` | Required honeypot string, at most 200 characters, and empty after trimming for a legitimate submission. |

Names, phone numbers, messages, and tokens reject unsafe ASCII control characters. Tabs and line endings remain available where their field grammar otherwise permits them. Email addresses reject all whitespace.

The handler evaluates the honeypot and timing signals while parsing the payload, before ticket validation:

- a non-empty honeypot returns generic `200 {"ok":true}` without email delivery;
- completion in less than 1,200 milliseconds returns the same generic success without email delivery;
- a timestamp more than 30 seconds in the future or more than two hours old is invalid;
- normal browser sessions are also limited by the shorter 30-minute verification ticket lifetime.

The browser records `startedAt` only when initial verification has succeeded and the first data-entry step opens, automatically or through Continue. A ticket refresh for an existing locked delivery does not reset it.

The silent success response prevents these low-cost bot signals from becoming a tuning oracle. It also means `200` is intentionally not proof that a honeypot or implausibly fast request produced email.

For a normal verified request, the server performs bounded DNS validation before creating a quota reservation. Each DNS exchange has a 3-second full-operation deadline and a 64 KiB JSON-response limit, and fixed resolver requests reject redirects. An explicit nonexistent domain, null MX, or domain with neither usable MX nor address fallback returns `422 invalid_email`. A timeout, transient resolver failure, oversized response, or indeterminate result returns `503 email_validation_unavailable`. DNS validation establishes domain routing only; it cannot prove that the mailbox exists, is deliverable, or belongs to the submitter.

## Verification ticket

Successful Siteverify validation sets `__Host-portfolio_contact_ticket`. The cookie has:

- `Path=/`;
- `Max-Age=1800`;
- `Secure`;
- `HttpOnly`;
- `SameSite=Strict`;
- no `Domain` attribute, making it host-only.

The ticket payload contains only schema version `1`, the submission UUID, an issued-at timestamp, and an expiry timestamp. It contains no contact fields. The payload is signed, not encrypted, but its contents are opaque identifiers and timing metadata rather than the message or contact details.

The signing key is derived from `TURNSTILE_SECRET_KEY` with domain-separated HKDF-SHA-256, then used for HMAC-SHA-256. No additional ticket secret is configured. The delivery endpoint rejects an absent ticket, duplicate cookie name, malformed or non-canonical encoding, oversized ticket, wrong signature size, invalid signature, wrong version, future-issued ticket beyond the 30-second allowance, altered lifetime, expired ticket, or mismatched submission UUID.

The application has no server-side ticket store, consumed-ticket record, or revocation list. The D1 quota row recognizes a submission UUID only for same-address, same-payload retries, but it is not a record of ticket consumption or final mail delivery. Successful delivery instructs the browser to clear the cookie. A failed delivery leaves it intact until expiry. Provider idempotency, the locked retry payload, exact origin enforcement, and the short lifetime limit duplicate-delivery risk; they do not turn the ticket itself into a database-backed single-use credential. Rotating `TURNSTILE_SECRET_KEY` invalidates outstanding tickets and changes the derived address, IP, payload, and delivery-configuration HMAC keys.

## Mail-domain validation and rolling quota

After payload and ticket validation, the handler validates only the domain portion of the normalized email address through bounded DNS lookups. It prefers MX records and falls back to A and AAAA only when the domain has no MX result. A null MX explicitly rejects mail. Resolver outages fail as a retryable service condition instead of treating the address as invalid.

Before calling Resend, the handler atomically reserves a slot in the `CONTACT_RATE_LIMIT_DB` D1 binding. The `contact_rate_reservations` table contains only:

| Column | Stored value |
| --- | --- |
| `submission_id` | Opaque submission UUID and primary key. |
| `email_hash` | HMAC-SHA-256 of `email.trim().toLowerCase()`. |
| `ip_hash` | Separately keyed HMAC-SHA-256 of the canonical Cloudflare connecting IP; `NULL` for legacy rows. |
| `payload_hash` | HMAC-SHA-256 fingerprint of the normalized full delivery payload. |
| `delivery_config_hash` | Opaque HMAC-SHA-256 fingerprint of the email renderer version and configured sender, recipient, and reply-to values. |
| `render_version` | Integer email-renderer version for the reserved delivery. |
| `reserved_at` | Reservation time as Unix epoch seconds. |
| `expires_at` | Rolling-window expiry as Unix epoch seconds. |

The address, IP, payload, and delivery-configuration HMAC keys are derived from `TURNSTILE_SECRET_KEY` with separate domain-separated HKDF contexts. The payload fingerprint includes every normalized delivery field, and the configuration fingerprint binds the renderer version plus sender, recipient, and reply-to configuration without storing either fields or configuration values in D1. No provider-specific dot removal or plus-alias rewriting occurs. D1 never receives the raw IP address, email address, name, phone number, message, or configured mailboxes. The Functions boundary accepts only a valid canonicalizable IPv4 or IPv6 value from Cloudflare's `CF-Connecting-IP`; it never uses forwarding headers or request fields as an IP substitute. Missing or invalid IP fails closed.

Expired rows are removed during reservation cleanup. One conditional insert within the D1 batch admits a new reservation only when all rolling budgets permit it: fewer than two active rows for the normalized email over 24 hours, fewer than ten for the IP over one hour, and fewer than 100 across that environment over 24 hours. Legacy rows without an IP hash still count globally and by email. Exhaustion returns generic `429 rate_limited`; `Retry-After` is the latest release needed across all exhausted budgets, bounded to 86,400 seconds. The environment-wide limit is shared, so one visitor can contribute to throttling others.

Reusing the same submission UUID is a free retry only when the email hash, payload fingerprint, delivery-configuration fingerprint, and renderer version all match. A retry can arrive from a different valid IP without changing its original IP accounting or reservation time. A mismatch is rejected. Rows created before migration `0003` have `NULL` delivery configuration and renderer fields; they fail closed rather than rerendering an uncertain prior send after a configuration or template change. A reservation is created before provider delivery and remains after a provider or network failure. Missing or unavailable D1 configuration or quota evidence fails closed with `503 service_unavailable`.

## Email delivery and idempotency

After DNS validation and quota reservation, the handler makes up to two sequential `POST https://api.resend.com/emails` requests with server-only bearer authorization. Each request has an eight-second deadline and is also bounded by the remaining 40-second delivery operation. Fixed Resend requests reject redirects, and the handler cancels each unread response body without waiting because it needs only the acceptance status. The operation deadline prevents starting a later mail stage, but cannot guarantee that a provider did not accept a request already in flight when a timeout or abort occurs. It sends the visitor confirmation first and sends the owner notification only after Resend accepts the confirmation request:

| Message | Destination | Reply-to | Content |
| --- | --- | --- | --- |
| Visitor confirmation | Validated visitor email | Fixed public `CONTACT_REPLY_TO_EMAIL` | Fixed receipt with correction instructions and absolute Privacy and Terms links; its subject and bodies do not echo submitted fields. |
| Owner notification | Private `CONTACT_RECIPIENT_EMAIL` | Validated visitor email | Compact name, clickable email, optional phone or “Not provided,” and message. |

Both messages use the configured `CONTACT_FROM_EMAIL` sender. The visitor subject is `I received your message!`; the owner subject is `New contact request from {FirstName} {LastName}` using already validated names. Owner notification HTML escapes user-controlled values, and both messages include plain-text alternatives. The visitor template contains no external images or tracking pixels. For the owner notification, the visitor controls only the validated `reply_to`; the sender, private owner destination, and remaining headers are fixed.

A reservation records the renderer version and original reservation time. A retry from an earlier renderer is rejected before any provider email request, since rendering different content under an existing key is unsafe. The visitor request uses `Idempotency-Key: portfolio-contact/visitor/<submissionId>` and the owner request uses `Idempotency-Key: portfolio-contact/owner/<submissionId>`. If the owner request fails after visitor acceptance, the browser keeps its locked payload and still-valid ticket; a retry repeats both calls, and the visitor key returns the original accepted result before the owner call is retried. If the ticket expires first, the browser refreshes verification with the original UUID and then repeats the same locked delivery request, preserving both provider keys and the byte-equivalent body. Resend currently documents a 24-hour idempotency window, returns the original result for an identical retry, and rejects reuse of the same key with a different payload. See [Resend idempotency keys](https://resend.com/docs/dashboard/emails/idempotency-keys).

Any network failure, timeout, redirect, or non-success provider response becomes `502 delivery_failed`. The handler reads only what it needs to establish provider acceptance and does not return provider response bodies or email identifiers. Acceptance is not mailbox verification: asynchronous rejection or bounce can still occur after the API call succeeds.

## Responses and headers

| Condition | Status | JSON error |
| --- | ---: | --- |
| Unsupported method | `405` | `method_not_allowed` |
| Missing or invalid required configuration | `503` | `service_unavailable` |
| Missing, malformed, or unlisted origin | `403` | `request_rejected` |
| Media type other than JSON | `415` | `unsupported_media_type` |
| Body over 16 KiB | `413` | `request_too_large` |
| Malformed, timed-out, or invalid JSON request | `400` | `invalid_request` |
| Form draft older than two hours | `409` | `request_expired` |
| Invalid Turnstile challenge or action, hostname, or custom-data mismatch | `400` | `verification_failed` |
| Exhausted transient Turnstile failure or provider integration fault | `503` | `verification_unavailable` |
| Missing, invalid, expired, or mismatched ticket | `401` | `verification_required` |
| Incorrect, expired, already used, or exhausted code | `400` | `invalid_email_code` |
| Missing or mismatched mailbox proof on delivery | `401` | `email_verification_required` |
| Unroutable or null-MX email domain | `422` | `invalid_email` |
| Email, IP, or environment rolling quota exhausted | `429` | `rate_limited`, with `Retry-After` |
| DNS lookup unavailable or indeterminate | `503` | `email_validation_unavailable` |
| Resend failure or timeout | `502` | `delivery_failed` |
| Accepted verification or delivery | `200` | none; body is `{"ok":true}` |
| Honeypot or implausibly fast delivery request | `200` | none; body is `{"ok":true}` without provider delivery |

After method validation, an invalid origin allowlist returns `503`. With a valid allowlist, an unauthorized origin or request host returns `403` before provider configuration is checked; an allowed origin still requires valid endpoint configuration.

Every Function response sets:

- `Cache-Control: no-store, max-age=0`;
- `Content-Type: application/json; charset=utf-8`;
- `Content-Security-Policy: default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
- `Permissions-Policy: camera=(), geolocation=(), microphone=(), payment=(), usb=()`;
- `Referrer-Policy: no-referrer`;
- `Strict-Transport-Security: max-age=31536000`;
- `X-Content-Type-Options: nosniff`;
- `X-Frame-Options: DENY`.

Cloudflare Pages does not apply `public/_headers` rules to Function-generated responses. Static pages receive the broader security headers from the release-generated `out/_headers`; its route-specific CSP hashes are derived from exported HTML. See [Security](SECURITY.md#response-headers-and-browser-policy). See [Cloudflare Pages custom headers](https://developers.cloudflare.com/pages/configuration/headers/).

## Configuration

### Browser build values

| Variable | Exposure and behavior |
| --- | --- |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Public and compiled into the browser bundle. A blank value makes the form unavailable. |
| `NEXT_PUBLIC_TURNSTILE_PREVIEW_SITE_KEY` | GitHub repository variable used only by CI. The preview build maps it into `NEXT_PUBLIC_TURNSTILE_SITE_KEY`; application code does not read the preview name directly. |

Pull-request builds receive neither deployment site key. Production and preview builds do not fall back to one another.

### Function values

| Variable | Storage | Required by |
| --- | --- | --- |
| `TURNSTILE_SECRET_KEY` | Encrypted Cloudflare secret | Verification and ticket validation for delivery |
| `RESEND_API_KEY` | Encrypted Cloudflare secret | Verification email and final delivery |
| `CONTACT_RECIPIENT_EMAIL` | Encrypted Cloudflare secret | Delivery only |
| `TURNSTILE_ALLOWED_HOSTNAMES` | Reviewed Wrangler variable | Verification only |
| `CONTACT_ALLOWED_ORIGINS` | Reviewed Wrangler variable | Both endpoints |
| `CONTACT_FROM_EMAIL` | Reviewed Wrangler variable | Verification email and final delivery |
| `CONTACT_REPLY_TO_EMAIL` | Reviewed Wrangler variable | Verification email and final delivery |
| `CONTACT_RATE_LIMIT_DB` | Environment-specific D1 binding | Email challenges, code-send limits, delivery quota, and retry identity |

`/api/contact/verify` can issue a ticket when delivery configuration is unavailable because it requires only the Turnstile secret, valid hostname allowlist, and valid origin allowlist. `/api/contact` does not need the hostname allowlist after a ticket exists, but it still needs the Turnstile secret to verify the ticket signature.

The production Wrangler values admit only the apex `https://nicolasmgioanni.dev` origin and its matching Turnstile hostname. The assigned Pages hostname and `www` are not authorized for contact POSTs; `www` is intended for the canonical redirect. The preview override allows only the stable `develop` Pages hostname and its HTTPS origin. Production and preview declare separate reviewed D1 database names and live IDs. If either database is deliberately replaced, update only that environment's ID and apply its tracked migrations before deployment. Secret values are configured separately in Cloudflare and are not present in `wrangler.jsonc`, so the repository cannot prove that they exist or are correct in a live environment.

For local testing, copy the placeholder-only example into the ignored local environment file and follow [Local development](../development/LOCAL_DEVELOPMENT.md#complete-contact-flow-development). Do not use production credentials locally.

## Abuse protection: enforced and external controls

### Enforced by repository code

- exact Function route allowlisting;
- POST-only JSON handlers;
- mandatory configured origin equal to the request target origin;
- streaming body-size and UTF-8/JSON validation;
- strict schemas and unknown-field rejection;
- required acknowledgments and field validation;
- honeypot and completion-time signals;
- one fresh server-side Turnstile validation per new logical message with exact action, hostname, and submission custom data;
- one bounded same-operation retry for transient Siteverify failure;
- signed, short-lived, submission-bound ticket;
- a single-use mailbox code, bounded guesses and resends, and server-checked proof for the draft and address;
- bounded mail-domain DNS validation;
- atomic pseudonymous email, IP, and environment rolling D1 quotas with keyed retry-payload binding;
- separate provider idempotency keys and locked same-payload retries;
- generic, non-cacheable Function responses.

### External operator requirement

The D1 delivery quotas do not replace an edge control for both endpoints. Production also requires an operator-managed Cloudflare rate-limit rule covering both exact paths, normally counted by source IP:

```text
http.request.uri.path in {"/api/contact/verify" "/api/contact"}
```

The live WAF state cannot be verified from this repository. Confirm the deployed rule, threshold, counting characteristic, mitigation timeout, action, and response through the Cloudflare dashboard and a controlled live test.

Do not place an interactive Managed Challenge on either JSON endpoint. The form already presents a visible Turnstile gate before contact fields, and an HTML challenge would add a second gate and change the JSON API response contract.

### Free plan burst protection

The [operator profile](../../security/contact-rate-limit.json) describes one rule in the zone’s `http_ratelimit` phase. It counts both paths together per IP and Cloudflare data center, across methods and proxied hosts in that zone. More than 30 requests in 10 seconds triggers a 10-second block. This starting threshold leaves room for several visitors sharing an IP. The [offline check](../../scripts/security/contactRateLimit.test.mjs) counts a compressed mix of normal visits, corrections and resends. Real traffic and [Cloudflare enforcement delays](https://developers.cloudflare.com/waf/rate-limiting-rules/) can differ. Keep the D1 quotas in force.

Before enabling the rule, record the existing configuration privately. Check the active plan, the single Free rule slot, other services on the same paths and whether the hostname is proxied. Preserve unrelated rules. The zone cannot protect a separate `pages.dev` hostname. The [future Terraform module](../../infra/modules/edge-controls/main.tf) assumes more entitlements and remains outside this workflow. Deploying the site does not install this profile.

After activation, compare the dashboard settings with the profile and check aggregate event counts for unintended blocks. If legitimate traffic is affected, disable only the newly added rule or restore the previously recorded configuration. Do not send real codes to test the limit.

The browser recognizes HTTP `429` from the status alone at every step. It discards the body, including HTML, and caps positive `Retry-After` guidance at 24 hours. A missing or invalid delay yields generic guidance. The message avoids identifying a specific quota because the edge, address, IP or environment may have triggered it.

Cloudflare documents custom JSON rate-limit block responses as a Pro-plan-or-higher feature. If JSON blocks are required, confirm that the active plan and selected Block action support them. Do not claim a custom JSON edge response on a plan that cannot configure one. See [Cloudflare rate-limit custom responses](https://developers.cloudflare.com/waf/rate-limiting-rules/create-zone-dashboard/#configure-a-custom-response-for-blocked-requests).

## Privacy, storage, and logging

The browser holds the draft in memory. The Turnstile cookie holds only the signed submission UUID, version and timing metadata. A separate host-only cookie carries proof of email verification. Challenge records contain keyed digests, counters, identifiers and timestamps. D1 stores the opaque submission UUID, keyed normalized-email and canonical-IP hashes, opaque keyed payload and delivery-configuration fingerprints, renderer version, and reservation and expiry times; it stores no raw contact fields or message. Expired rows stop counting at expiry and are removed during later reservation cleanup. Cloudflare processes request metadata and the verification token; Siteverify also receives the optional Cloudflare-provided IP value. DNS resolution processes the email domain. Resend and the receiving mail systems process the complete email messages and delivery metadata. The visitor confirmation does not repeat submitted contact details; the supplied address still routes it to the recipient.

Each Function emits one structured `contact_request_complete` console event on completion, including early returns and exceptions. It contains only the fixed endpoint, coarse response outcome, final stage, and bounded duration buckets for the request and visited stages. Email-code sending groups its D1 and mail work into one stage. Telemetry failures are ignored, and exceptions are never logged. Records contain no request fields, personal data, identifiers, provider responses, or error details. Cloudflare, Resend, and mailbox-provider logs and retention remain separate from these application records. Cloudflare log availability, retention, quotas, and alerting depend on provider configuration and plan; local tests do not establish live collection.

The private recipient is never returned in an endpoint response or included in the browser bundle. The configured sender and fixed reply-to are intentionally public identities and are not substitutes for the private destination inbox.

The direct email link bypasses the two contact Functions, their ticket, and their form-specific validation. Messages sent that way are processed directly by the visitor's and recipient's mail systems.

## Verification coverage and limits

The automated tests cover the visible upfront gate, five wizard steps, two acknowledgments, 500-character boundary, expiry and error recovery, repeated-click blocking, exact client request bodies, standalone completion, subsequent new messages, notices and locked retries, field validation, Turnstile widget callbacks, handler order, body and schema rejection, origin and configuration failure, action, hostname and custom-data binding, bounded Siteverify retry, ticket signing and tamper checks, DNS outcomes, D1 reservation and concurrency behavior, sequential provider calls, email escaping, idempotent partial-failure retry, route allowlisting, and legal-page disclosures.

Deployment smoke testing performs unauthenticated `GET` requests to both Function paths and requires `405` JSON responses. On identity-only hosts it also requires `403` for empty POSTs with both the host’s own Origin and a spoofed canonical Origin. This proves that both routes are deployed and reject the wrong method. It does not prove live Turnstile validation, cookie acceptance, D1 migration state, DNS behavior, WAF state, Resend delivery, sender-domain verification, recipient correctness, or mailbox receipt.

The PR gate also runs actual local workerd with isolated provider fixtures: successful plain/JSON exchanges work, and all 100 statuses in the 3xx range leave redirect destinations untouched. This proves runtime transport behavior without live provider credentials; it does not establish post-deployment verification or mail receipt. Browser coverage exercises fixed verification geometry, theme and motion changes, stacked notifications, domain typos, and preserved completion/recovery.

Useful focused verification:

```powershell
npx --no-install vitest run functions/api/contact/verify.test.ts functions/api/contact.test.ts src/app/contact/contact.test.tsx src/features/contact/components/contactRequest.test.ts src/features/contact/components/TurnstileWidget.test.tsx src/features/contact/components/contactFormValidation.test.ts
npx --no-install vitest run scripts/contactTransport.integration.test.ts scripts/contactEmailVerification.workers.integration.test.ts scripts/updateContactTlds.test.mjs src/features/contact/components/ContactNotifications.test.tsx
npm run docs:check
```

For a no-mail release preview, complete the visible gate, inspect its success transition and the first two steps, and stop before selecting `Send verification code` on the email step. The fixture-backed browser tests cover the remaining steps. Complete end-to-end activation still requires a separately authorized controlled live test on each allowed hostname without printing tokens, contact bodies, recipient values, or provider responses.

## Change rules

When changing either endpoint or the client contract:

1. Update browser and server schemas together.
2. Preserve exact route scoping in `public/_routes.json`.
3. Reassess origin, body, timing, ticket, privacy, logging, and rate-limit behavior.
4. Keep secrets server-only and public site keys environment-specific.
5. Add tests for success, failure, retry, timeout, and generic responses.
6. Update this guide, [Security](SECURITY.md), [Deployment](../operations/DEPLOYMENT.md), and the [Security checklist](SECURITY_CHECKLIST.md).
7. Verify the active Cloudflare and Resend configuration separately from repository tests.
