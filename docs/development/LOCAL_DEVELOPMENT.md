# Local Development

Smart Portfolio uses Node.js, npm, Next.js App Router, a build-time CSV or XLSX content generator, and Cloudflare Pages Functions. The core portfolio routes render as a static export. The complete contact flow requires Wrangler because Next.js development mode does not run Pages Functions.

Local commands validate repository behavior and local emulation only. They do not establish current Cloudflare, GitHub, DNS, WAF, Turnstile, Resend, or mailbox state; [Implementation inventory](../architecture/IMPLEMENTATION_INVENTORY.md) maps those operator-managed boundaries.

## Prerequisites

- Git, to clone the repository and create focused branches or worktrees.
- Node.js ^22.22.2, ^24.15.0, or >=26.0.0. Node.js 22 matches `.nvmrc` and GitHub Actions.
- npm.
- PowerShell for the Windows convenience commands, or Node.js for the cross-platform equivalents.
- Chromium installed through Playwright when running browser regressions.

Follow the numbered [fresh-clone path](#fresh-clone-path) below to clone, prepare, run, and verify a local checkout.

## Dependency contract

This is an npm project, so it does not use Python's `requirements.txt` convention.

| File | Role |
| --- | --- |
| `.nvmrc` | Selects the supported Node.js major release: Node 22. |
| `package.json` | Declares the supported Node.js range, direct dependencies, development tools, and project commands. |
| `package-lock.json` | Locks the complete dependency tree consumed by `npm ci` locally and in GitHub Actions. |

Use [npm ci](https://docs.npmjs.com/cli/v10/commands/npm-ci/) for a clean, reproducible install. It removes an existing `node_modules` directory and fails when the lockfile and manifest are out of sync; use `npm install` only when intentionally changing dependencies and commit the matching lockfile update.

No Python runtime, global Next.js installation, or global Wrangler installation is required. `npm ci` installs both application dependencies and the pinned development dependencies used for builds, tests, content generation, Playwright, and Wrangler commands.

## Fresh-clone path

Use this small cross-platform path to confirm that a new checkout can build and run with local template content:

1. Clone the repository and enter it:

   ```bash
   git clone https://github.com/nicolasgioanni/Smart-Porfolio.git
   cd Smart-Porfolio
   ```

2. Prepare the checkout and explicitly generate the selected local content source:

   ```bash
   npm run setup:local:node -- --force-generate
   ```

   The helper creates the ignored `.env` when needed. Its blank workbook URL and `PORTFOLIO_REQUIRE_REMOTE_CONTENT=false` defaults select the checked-in templates, so no credentials are required for this static UI path.

3. Start the static UI server and open the URL it prints:

   ```bash
   npm run dev:smart:node
   ```

   Confirm the home page and one detail route load, then stop the server with <kbd>Ctrl</kbd>+<kbd>C</kbd>.

4. Install Chromium and run the routine pull-request gate:

   ```bash
   npx playwright install chromium
   npm run verify:priority
   ```

Use `npm run dev:pages` only when testing the built export with local Pages Functions. Its additional development credentials and local D1 behavior are covered in [Complete contact-flow development](#complete-contact-flow-development).

## Automated setup

### Windows

```powershell
npm run setup:local
```

### Cross-platform

```bash
npm run setup:local:node
```

Setup performs the following work:

1. Finds the project root and checks Node.js and npm.
2. Stops when Node.js falls outside the supported range.
3. Creates `.env` from `.env.example` only when `.env` does not exist.
4. Reuses a valid dependency installation when package, setup, Node.js, and npm identities match.
5. Runs `npm ci` when the lockfile exists and installation is required.
6. Generates content when its recorded source, schema, environment selection, or toolchain hashes no longer match the generated snapshot.

An existing `.env` is never overwritten. The [fresh-clone path](#fresh-clone-path) shows how to force an initial generation when a local source must be selected explicitly.

Useful setup flags:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/setup-local.ps1 -ForceInstall
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/setup-local.ps1 -ForceGenerate
```

The Node entry point accepts the equivalent `--force-install` and `--force-generate` flags.

## Environment configuration

`.env.example` is the complete placeholder reference. Copy only development values into the ignored `.env` file.

| Group | Variables | Used by |
| --- | --- | --- |
| Content | `PORTFOLIO_WORKBOOK_URL`, `PORTFOLIO_REQUIRE_REMOTE_CONTENT` | Content generator |
| Browser build | `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Contact page bundle |
| Preview build reference | `NEXT_PUBLIC_TURNSTILE_PREVIEW_SITE_KEY` | GitHub preview build selection, not local fallback |
| Turnstile runtime | `TURNSTILE_SECRET_KEY`, `TURNSTILE_ALLOWED_HOSTNAMES` | Verification Function |
| Delivery runtime | `RESEND_API_KEY`, `CONTACT_RECIPIENT_EMAIL`, `CONTACT_FROM_EMAIL`, `CONTACT_REPLY_TO_EMAIL` | Delivery Function |
| Origin control | `CONTACT_ALLOWED_ORIGINS` | Both contact Functions |
| Delivery quotas | `CONTACT_RATE_LIMIT_DB` from `wrangler.jsonc` | Local D1 emulation; no environment variable |

Local delivery requests require a valid `CF-Connecting-IP` fixture at the Functions boundary; a missing or invalid value fails closed, and forwarding headers are not substitutes. The production boundary trusts the Cloudflare-supplied header and has no local-bypass switch.

Leave `PORTFOLIO_WORKBOOK_URL` blank and `PORTFOLIO_REQUIRE_REMOTE_CONTENT=false` to use checked-in templates. A configured workbook URL is still an anonymous public download. Do not place production provider credentials or production contact secrets in the local file.

## Static UI development

### Smart startup

Windows:

```powershell
npm run dev:smart
```

Cross-platform:

```bash
npm run dev:smart:node
```

The startup helper checks dependencies and generated content, chooses the requested port or the next available port, prints the URL, and starts `next dev`.

PowerShell options:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/start-dev.ps1 -Port 3000
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/start-dev.ps1 -Verify
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/start-dev.ps1 -ForceInstall
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/start-dev.ps1 -ForceGenerate
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/start-dev.ps1 -NoOpen
```

`-NoOpen` is accepted for compatibility. The helper prints the URL and does not open a browser. With the default port request, it searches through port `3010` when necessary.

For direct Next.js development:

```bash
npm run dev
```

These Next.js modes support portfolio UI work, the desktop header and mobile bottom dock, themes, motion, and client-side form rendering. Requests to `/api/contact/verify` and `/api/contact` require the Wrangler mode below.

## Content generation

Templates live under `src/content/templates`. Generate normalized content with:

```bash
npm run generate:content
```

The command validates the selected source and writes `src/content/generated/portfolio.generated.json`. Edit the templates or workbook, not the generated JSON.

`npm run build` has a `prebuild` lifecycle step and therefore regenerates content before Next.js runs. `npm run build:generated` skips that lifecycle fetch and consumes the existing generated JSON. The latter is the CI build command after the workflow has already fetched and validated its one candidate snapshot.

See [Local Content Editing](../content/LOCAL_CONTENT_EDITING.md), [Content Pipeline](../content/CONTENT_PIPELINE.md), and [Content Sheet Schema](../content/CONTENT_SHEET_SCHEMA.md) for authoring rules.

## Complete contact-flow development

The full flow needs a development Turnstile widget, development provider credentials, an exact local origin, and Wrangler.

1. Set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` before building. Next.js compiles it into the browser bundle.
2. Configure a matching Managed development widget for the exact local hostname. Do not add local hosts to the production widget. The client owns `execution: "render"` and `appearance: "always"` for the visible gate.
3. Set `TURNSTILE_SECRET_KEY` and `TURNSTILE_ALLOWED_HOSTNAMES` for that widget.
4. Set both local origins in `CONTACT_ALLOWED_ORIGINS` only if both are used. Scheme and port are part of the comparison.
5. Use restricted development delivery credentials and a controlled test destination.
6. Keep the tracked `preview_database_id: contact-rate-limit-local`; do not substitute either remote D1 ID for local development.
7. Build, migrate the local D1 database, and serve the static output plus Functions:

```bash
npm run dev:pages
```

The package command runs:

```bash
npm run build
npm run db:migrate:local
npx --no-install wrangler pages dev out --env-file .env
```

Wrangler normally serves at `http://localhost:8788`. It reads local Function values from `.env`; Next.js and the content generator use the same file during the preceding build. D1 data persists under the ignored `.wrangler/` local state and does not contact production or preview unless a command explicitly requests remote mode.

The visible security gate precedes five steps for names, contact details, email verification, the message, and review. The flow is split across two same-origin endpoints:

1. The browser renders Turnstile with a fresh submission UUID in `cData` before showing contact fields.
2. The browser sends the fresh Turnstile token and opaque submission ID to `/api/contact/verify`.
3. The Function verifies the exact `portfolio_contact` action, allowed hostname, and matching `cdata`, then sets a 30-minute signed, `HttpOnly`, `Secure`, `SameSite=Strict`, host-only ticket cookie bound to the submission ID. One transient Siteverify failure receives one bounded retry with the same operation-scoped idempotency UUID.
4. Successful verification enables Continue and opens the form after 500 milliseconds unless the visitor continues sooner. Opening the form records the form-start time. Selecting `Send verification code` after the email and optional phone number requests a verification email. Use a development inbox you control. Enter the eight-digit code to reach the message step. Review requires two acknowledgments, and the message accepts at most 500 characters.
5. Send request locks the reviewed payload and submits it with the same ID to `/api/contact`.
6. The delivery Function validates the signed ticket and the proof for the destination mailbox, checks the mail domain, and reserves one of two rolling 24-hour local D1 slots without calling Siteverify again.
7. It asks Resend to accept the visitor confirmation first and then the owner notification, using separate idempotency keys.
8. Successful delivery clears both verification cookies. A delivery failure retains a still-valid ticket and reservation for a safe same-ID retry. An expired ticket returns the same locked UUID, start time, and payload to the gate; successful refresh returns to locked review without auto-delivery. A new logical message always receives a fresh token and UUID, then a fresh form-start time when its form opens.

Cloudflare dummy tokens report the action `test`, while the application requires `portfolio_contact`. Use a development widget that returns the configured action and custom data. Do not weaken action or submission-binding validation for local convenience.

Wrangler local mode exercises the checked-in `_routes.json`, `_headers`, D1 binding, and migrations. It does not prove remote D1 bindings or migration state, production DNS and WAF behavior, custom-domain configuration, provider secrets, or mailbox delivery.

## Verification

Run the portable priority gate for routine pull-request work:

```bash
npx playwright install chromium
npm run verify:priority
```

`verify:priority` generates one content snapshot, then runs documentation integrity, the audited dependency gate, lint, typecheck, selected Vitest and browser regressions, and `build:generated`. Its browser selection includes skeleton alignment and held-navigation transitions, Recommendations, Experience, and Research, but omits the Linux-only skeleton visual comparison. The build consumes that same snapshot without another content fetch.

Install Chromium and run `npm run verify:full` on Ubuntu 24.04 for a release candidate. Its screenshot comparison is Linux-only. Full CI derives its browser assignments from one complete discovery set: two Ubuntu Chromium functional shards, a separate Linux visual selection, and narrow Firefox/WebKit selections. The visual selection is separate from the functional shards; keep it out of local Windows priority runs. See [CI input and evidence contracts](../quality/CI_CONTRACTS.md) for the authoritative graph. Each Playwright command starts an owned Next.js server on port `3100` by default. It does not reuse a running server, so set `PLAYWRIGHT_PORT` to an unused port when another worktree is active. Browser artifacts are written to ignored `test-results/` and `playwright-report/` directories.

The compatibility local gate remains available:

```bash
npm run verify
```

`verify` generates one content snapshot, then runs documentation integrity, the audited dependency gate, lint, typecheck, the full Vitest suite, and `build:generated`. It does not install Chromium or run Playwright.

The smart local wrapper prepares dependencies when needed, then runs the same gate:

```powershell
npm run verify:local
```

Cross-platform:

```bash
npm run verify:local:node
```

The shared runner records the snapshot inputs and builds with `build:generated`, so verification does not fetch content again after its initial generation.

Use [Testing](../quality/TESTING.md) for the command matrix, test inventory, and CI coverage.

## Inspecting the static export

Build the export:

```bash
npm run build
```

Next.js writes static HTML, route payloads, assets, `_headers`, `_routes.json`, and `content-version.json` to `out/`. A plain static server is sufficient for page-only inspection. Use `npm run dev:pages` when the test includes either contact Function.

Do not treat ignored local `out/` files as a verified deployment artifact. CI creates and validates `artifact-integrity.json` only for deployable candidates.

## Cleaning local artifacts

Default cleanup removes `.next` and `out`. Playwright output directories are ignored but are not removed by the cleanup helpers:

```powershell
npm run clean:local
```

Cross-platform:

```bash
npm run clean:local:node
```

Optional PowerShell commands:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/clean-local.ps1 -GeneratedContent
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/clean-local.ps1 -NodeModules
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/clean-local.ps1 -All
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/clean-local.ps1 -All -Force
```

Removing `node_modules` requires confirmation unless `-Force` is supplied. Cleanup preserves templates, public assets, and `.env`.

## Next steps

- [Troubleshooting](TROUBLESHOOTING.md)
- [Testing](../quality/TESTING.md)
- [Deployment](../operations/DEPLOYMENT.md)
- [Operations](../operations/OPERATIONS.md)
