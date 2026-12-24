# Testing

Smart Portfolio uses a layered quality gate for documentation, static content, React behavior, style contracts, Cloudflare Pages Functions, deployment automation, and the exported build. This guide maps each command to the behavior it actually verifies.

## Supported environment

| Setting | Value |
| --- | --- |
| Node.js | ^22.22.2, ^24.15.0, or >=26.0.0 locally; Node.js 22 in CI |
| Package installation | `npm ci` from `package-lock.json` in CI |
| Test runner | Vitest 5.1.1 |
| Default test environment | jsdom |
| DOM assertions | Testing Library and `@testing-library/jest-dom` |
| Browser runner | Playwright 1.x with Chromium plus narrow Firefox critical, WebKit critical, and WebKit mobile Research/Projects projects |
| TypeScript mode | Strict, no emit |
| CI runner | Candidate, validation, verification, and deploy jobs: `ubuntu-24.04`; scheduled heartbeat: `ubuntu-latest` |

`vitest.config.ts` enables globals, loads `vitest.setup.ts`, maps `@` to `src`, excludes `tests/e2e/`, and uses one fork worker so local D1 and jsdom contracts do not compete for host resources. Playwright likewise runs one worker and starts an owned Next.js server; select a unique `PLAYWRIGHT_PORT` when another worktree is active. The verification path has one explicit Ubuntu 24.04 and Node 22 configuration, not a multi-platform test matrix.

## Command matrix

| Command | What it runs | Important behavior |
| --- | --- | --- |
| `npm run docs:check` | Dependency-free Markdown validator | Does not make network requests |
| `npm run test:observability` | Contact redaction, posture, scheduled workflow, DNS, Postmark and the [DMARC guard](../operations/RUNTIME_POSTURE.md#private-dmarc-guard) | Offline SQLite and local workerd/D1 exercise signed events, controlled receipts, retention, report continuity, status privacy, claims, drift, both rollback stages and lockout. Verify actual routing, delivery and provider access separately |
| `npm run health:public` | Live, read-only HTTP and DNS checks | Uses no secrets. Does not submit forms, send mail, inspect private reports or run as a PR gate |
| `npm run generate:content` | Content source download or template read, normalization, validation, and generated JSON write | Uses `.env` when run through the CLI |
| `npm run lint` | ESLint over the repository with `--max-warnings=0` | Generated content and build directories are ignored; direct library/component import boundaries cover alias and relative specifiers |
| `npm run typecheck` | `next typegen && tsc --noEmit` | Regenerates Next route types and the ignored managed `next-env.d.ts` before strict TypeScript checking |
| `npm run test:priority` | High-risk documentation, deployment, contact, shared dialog, typography, theme palette, Projects, Research, Experience, Recommendations, navigation, and skeleton contracts | Focused local unit and contract gate; it includes `SmartLink` route recognition and internal-link behavior, every Function test under `functions/`, and feature directories for future shared-detail tests. |
| `npm run test:footer` | Two focused footer regression files | Use while changing the footer; release CI covers them through `test` |
| `npm run test:navigation` | Focused mobile rail, header, responsive-query, theme, and navigation style tests | Use while changing navigation; release CI covers them through `test` |
| `npm run test:skeletons` | Focused skeleton component, content, style, and page-entry tests | Protects route fallback semantics, fixture geometry, and static no-motion placeholders |
| `npm run test:e2e:priority` | Playwright skeleton alignment and held-navigation transitions, navigation, footer, mocked-contact, Recommendations, Projects, Experience, and Research flows | Portable local focused browser command; uses no provider credentials or delivery endpoint and intentionally excludes Linux-only visual comparison |
| `npm run test:e2e:full` | Every supported Playwright specification in one Chromium process | Local Chromium aggregate. Full CI derives the same discovery into two functional Chromium shards, a separate Linux visual gate, and Firefox critical, WebKit critical, and WebKit mobile Research/Projects coverage |
| `npm run test:e2e:contact` | Playwright contact flow specification in Chromium | Mocks Turnstile and both same-origin contact endpoints; never submits to a provider |
| `npm run test:e2e:accessibility` | Axe scan of all public routes and selected interactive states in Chromium | Requires zero violations and uses no rule suppression |
| `npm run test:e2e:critical:firefox` | Narrow navigation, theme, dialog, and mocked-contact recovery path in Firefox | Does not run Linux skeleton screenshots |
| `npm run test:e2e:critical:webkit` | The same narrow critical path with the iPhone 13 WebKit project | Supplements, but does not claim, physical-device Safari validation |
| `npm run test:e2e:navigation` | Playwright navigation specification in Chromium | Uses port 3100 by default and starts its own local server |
| `npm run test:e2e:skeletons:alignment` | Playwright resolved-page versus canonical-loader geometry specification | Covers direct header line boxes, wrap boundaries, generated Experience copy, detail footprints, overflow, themes, and reduced motion in inert same-origin fixtures |
| `npm run test:e2e:skeletons:visual` | Linux-only Playwright screenshot specification | Captures or compares 25 reviewed skeleton geometry baselines on Ubuntu 24.04 only, rejecting browser diagnostics before any screenshot |
| `npm run test:e2e:skeletons` | Playwright alignment, route-transition, and visual skeleton specifications | Runs the direct geometry matrix, holds non-prefetch RSC navigation for each non-Home route, and includes the Linux visual matrix; it does not claim static-export streaming |
| `npm run test:e2e:footer` | Playwright footer specification in Chromium | Covers every route, first paint, client navigation, restored scroll, and scroll activation |
| `npm run test:e2e:recommendations` | Playwright recommendation specification in Chromium | Samples desktop geometry through expansion and dismissal, then checks responsive and reduced-motion behavior |
| `npm run test:e2e:experience` | Playwright experience specification in Chromium | Protects detail-level switching, disclosure semantics, responsive controls, and reduced-motion behavior |
| `npm run test:e2e:research` | Playwright research specification in Chromium | Protects research-card alternation, accessible detail disclosures, responsive stacking, reduced-motion behavior, graphical abstracts, and the CytoCV video modal |
| `npm run test` | Complete Vitest suite, including local D1 and Workers transport integration coverage | Uses mocks, jsdom, isolated local D1, and local workerd; no live provider credentials |
| `npm run build` | `prebuild`, Next.js static export, segment-cache normalization, then content-version write | Regenerates content before building |
| `npm run build:generated` | Next.js static export, segment-cache normalization, and content-version write | Consumes existing generated JSON without another content fetch |
| `npm run release:build`, `release:compile`, `release:package`, `release:runtime`, and `release:verify` | Explicit accepted-snapshot build, CSP/Functions compilation, sealed package, local runtime/static-browser check, and verification | Full CI invokes the sealed-release stages with immutable accepted inputs and emits v2 release identity. Local callers must supply explicit identities; ordinary `build:generated` without `RELEASE_TARGET` retains v1 metadata |
| `npm audit` | Locked full dependency graph audit | Covers development and deployment dependencies |
| `npm audit --omit=dev` | Locked production dependency graph audit | Covers the deployed runtime dependency graph |
| `npm run audit:check` | Full locked audit with exact, expiring GHSA exceptions | Blocks unlisted, expired, and production findings |
| `npm run test:quality:properties` | Seeded contact payload, origin, ticket, and UTF-8 boundary cases | Deterministic bounded loops; no live provider or remote D1 |
| `npm run test:quality:mutations` | Exact compiled contact-payload guard mutants against shared boundary assertions | A surviving unknown-schema, consent, or submission-ID mutant fails the test |
| `npm run test:quality:payload` | Route, initial-JavaScript, framework, and asset-role gzip budget | Requires the generated `out/` and `.next/` directories from `build:generated` |
| `npm run db:migrate:local` | Pending tracked migrations against Wrangler's local D1 state | Never targets preview or production |
| `npm run verify` | One content snapshot, docs check, dependency audit, lint, typecheck, full Vitest suite, and generated-snapshot build | Compatibility local gate; does not install Chromium or download content again during the build |
| `npm run verify:priority` | One content snapshot, docs check, dependency audit, lint, typecheck, priority Vitest and browser suites, and generated-snapshot build | Portable focused local gate; install Chromium first. Full CI runs the visual skeleton selection in its separate Ubuntu job |
| `npm run verify:full` | One content snapshot, docs check, dependency audit, lint, typecheck, complete Vitest suite, Chromium Playwright aggregate, and generated-snapshot build | Local complete Vitest plus Chromium aggregate; checked-in full CI additionally requires Firefox critical, WebKit critical, and WebKit mobile evidence, with Linux visual comparison on Ubuntu 24.04 |
| `npm run verify:local` | Dependency preparation, then `verify` | The shared runner creates one snapshot and uses `build:generated` |

The checked-in CI graph, artifact receipts, browser partition, and deploy eligibility are defined in [CI input and evidence contracts](CI_CONTRACTS.md). This guide describes local commands and repository wiring; it does not prove that a hosted workflow or deployment completed.

Use the cross-platform `verify:local:node` alias when PowerShell is unavailable.

## Documentation integrity

Run:

```bash
npm run docs:check
```

`scripts/validateDocumentation.mjs` reads `README.md`, every Markdown file under `docs/` and `.agents/`, and Markdown under `infrastructure/` or `infra/` when either exists. It requires the root agent bootstrap (`AGENTS.md`, `.agents/README.md`, and `.agents/knowledge/SYSTEM_DECISIONS.md`) and `.agents/agent-map.json`. It checks:

- Exactly one H1 per document.
- Balanced fenced code blocks.
- Resolution and exact capitalization of relative Markdown, image, reference, HTML `href`, and HTML `src` links.
- Rejection of relative links that escape the repository.
- Rejection of links to local environment files or generated output directories.
- Rejection of absolute Windows, macOS, and Linux user paths, credential-bearing URLs, key-shaped values, and sensitive assignments without printing their values.
- Localhost URL use only in the approved local-development documents.
- Rejection of workbook URL patterns and obvious unresolved placeholders.
- Validation of repository-local agent skill frontmatter and links.
- Rejection of prose that presents generated output directories as committed source.
- The ordered bootstrap's combined 12 KiB budget, each agent card's 6 KiB budget, direct card links to owned code, tests, and anchored documentation, and a manifest owner or explicit reason for every relevant source, test, documentation, CI, infrastructure, and functional root file, including dotfile and extensionless configuration.
- Rejection of relevant root or source symlinks rather than silently skipping their targets during ownership discovery.
- Existing in-repository manifest references only: map documents, documentation, entrypoints, tests, reuse primitives, and explicit exceptions cannot traverse through a file or parent-directory symlink.
- Known `npm run` commands in checked Markdown, unless a narrow document-and-reason manifest exception registers an illustrative command.
- Tracked `infrastructure/` or `infra/` paths need an owning card with documentation and checks.

The portable [agent map](../development/AGENT_MAP.md) explains routing and cards; the manifest is the machine-readable ownership source. Minimal unit fixtures must explicitly set `requireOwnershipMap: false`. The validator inventories Git-tracked and nonignored files when Git is available, and fails closed if Git inventory fails; a privacy-safe fallback is reserved for non-Git fixtures. Ignored local environment files are never read for ownership coverage, while the checked-in `.env.example` template has an explicit exception. It does not check external-link availability. Its fixture tests live in `scripts/validateDocumentation.test.mjs`.

## Content pipeline coverage

| Area | Authoritative tests | Coverage |
| --- | --- | --- |
| CSV parsing and normalized content shape | `src/lib/content/content.test.ts` | Fields, IDs, URLs, research-media path and pairing rules, dates, ordering, selection, empty states, and profile helpers |
| Workbook download boundary | `scripts/portfolioContentGeneration.test.ts` | Anonymous HTTPS URL, bounded retry and backoff, fresh attempt signals, stalled-body cancellation, byte cap, response validation, and strict failure behavior |
| Workbook structure | `scripts/portfolioContentGeneration.test.ts` | Exact worksheets, normalized titles, visibility, headers, dimensions, cells, formulas, schema errors, and an ExcelJS data-bar write/read round trip that exercises its UUID extension path |
| Semantic hashing | `scripts/portfolioContentGeneration.test.ts` | Canonical normalized content subset, research-media fields, and `generatedAt` preservation |
| Public asset references | `scripts/demoAssets.test.mjs`, `scripts/pngMetadata.test.mjs` | Referenced local assets and the three curated research abstracts exist and are non-empty; configured media stays under its allowlisted directory and extensions; Research PNG IHDR, palette, critical-chunk, zlib, Adam7 scanline, and nonempty image-data ordering semantics; stat-before-read size rejection; protected byte/chunk/decoded-data/dimension/canvas ceilings; restricted metadata absence; and dimensions, exact byte length, complete-file SHA-256, and IDAT-stream SHA-256 for every curated abstract |
| Environment placeholders | `scripts/envConfiguration.test.mjs` | Supported variables, ignored local files, and removal of legacy variable families |
| D1 configuration and schema | `scripts/d1Configuration.test.mjs`, `scripts/d1Reservation.integration.test.ts`, `scripts/contactQuota.workers.integration.test.ts` | Distinct pinned remote UUIDs, local isolation, minimal reservation and payload-fingerprint columns, indexes, migration-before-deploy ordering, and real local-D1 changed-payload and third-reservation refusal, concurrent Workers/D1 email, IP and environment caps, retries and release boundaries |

These are unit and integration-style tests with temporary files and injected fetch implementations. They do not download the production workbook during pull-request verification.

## Contact-system coverage

Use mocked providers for all verification and delivery tests. Exercise non-JSON throttling at the gate, code send, code confirmation and final submission. Verify that a code resend revokes prior mailbox proof. The local D1 tests cover atomic state changes without establishing inbox delivery.

| Layer | Authoritative tests | Coverage |
| --- | --- | --- |
| Client field validation | `src/features/contact/components/contactFormValidation.test.ts` | Required fields, trimming, control-character rejection, email suffix and Punycode rules, phone, 500-character message boundary, and shared limits |
| Cloudflare Free rule | `scripts/security/contactRateLimit.test.mjs` | Offline path and field checks plus a shared-IP request budget. Live settings require independent readback. |
| Client request transport | `src/features/contact/components/contactRequest.test.ts` | Same-origin JSON request shape, 16 KiB response limit, malformed-response handling, and request cancellation |
| Workers transport | `scripts/contactTransport.integration.test.ts` | Actual local workerd plain/JSON success and every 3xx rejection, with zero destination requests or credential forwarding |
| IANA snapshot | `scripts/updateContactTlds.test.mjs` | Complete attributed offline suffix set, bounded explicit updater, malformed/oversized input, and no build-time download |
| Contact notifications | `src/features/contact/components/ContactNotifications.test.tsx` | Body portal, three-card capacity, duplicates, independent expiry, pause/resume, announcements, focus recovery, dismissal, and reduced motion |
| Contact step transitions | `src/features/contact/components/useContactStepTransition.test.tsx` | Measured-height completion, replacement-animation isolation, content-resize interruption, frame removal, reduced-motion updates, and unsupported-animation fallback |
| Turnstile widget | `src/features/contact/components/TurnstileWidget.test.tsx` | Visible upfront rendering, submission custom data, success, expiry, reset, theme, and missing-key failure |
| Contact route | `src/app/contact/contact.test.tsx` | Hard-gate isolation, 500-millisecond transition and Continue fallback, five wizard steps including inbox verification, two acknowledgments, challenge and two-hour draft recovery, 30-second verification and 45-second delivery deadlines, unmount cancellation, retry focus, repeated-click blocking, exact payload, standalone success, subsequent-message gates, and locked retries |
| Verification Function | `functions/api/contact/verify.test.ts` | Method, target-bound origin, media type, body cancellation and contract, restrictive JSON headers, 25-second operation deadline, Siteverify action, hostname and custom-data binding, operation-scoped bounded retry, transient failure mapping, remote IP, and signed cookie |
| Delivery Function | `functions/api/contact.test.ts` | Method, target-bound origin, media type, body size, schema, restrictive JSON headers, 40-second operation deadline, ticket, DNS, three-second D1 bound, rolling quota concurrency, stable configuration/renderer retry identity, sequential idempotent delivery, provider deadline, and retry |
| Mailbox verification and delivery | `scripts/contactEmailVerification.workers.integration.test.ts` | Local workerd and migrated D1 exercise code issuance, concurrent limits, single use, expiry, mailbox binding, and same-payload delivery retries with fixture providers. |
| Contact styles | `src/features/contact/contactStyles.test.ts` | Notice tones, focus, disabled, responsive, wrapping, animation, and reduced-motion contracts |
| Legal disclosures | `src/features/legal/components/legal.test.tsx` | Contact processing, pseudonymous reservation storage, DNS validation, retention, and published notices |

The Function tests call exported handlers with web-standard `Request` and `Response` objects while mocking Turnstile, DNS, D1, and Resend. They do not execute in a real Workers runtime, cross a WAF rule, use live provider credentials, mutate remote D1, or send production email.

Contact deadline tests wait for the mocked key derivation, D1 batch, or email request to start before advancing the fake clock. Browser email-code tests wait for the rendered resend cooldown before advancing it. This keeps the timeout boundary independent of how quickly the host runs WebCrypto.

The separate transport integration test executes the actual shared transport in local workerd through the Miniflare version pinned alongside Wrangler. Its local provider fixture accepts credential-bearing requests and advertises redirects to an instrumented destination. Both helpers must accept successful exchanges and reject every status from 300 through 399 without a destination request. This catches Workers API incompatibilities that Node mocks miss. It runs in the local priority suite and, in the full CI graph, the unit-integration job; it does not prove live Turnstile, WAF, DNS, or Resend configuration.

The contact browser specification also checks unchanged gate geometry across loading, expiry, widget shrink/removal, failure, retry, pending server confirmation, and success at desktop/mobile widths, in all themes and reduced motion. Its normal-motion geometry baseline waits for the finite route-entry animation to finish. It samples the contact card and normal-flow email fallback during measured grow and shrink transitions, checks rapid rebase, and retains reduced-motion immediate behavior. Normal-motion Back cases use the actual scrolled lower-step control at desktop and phone widths, then verify settled heading focus, viewport visibility, released clipping, and preserved values. It also covers stacked notification peeks, touch/keyboard expansion and dismissal, focus recovery, viewport scrolling, email suffix typos, and retained completion/recovery. Unit tests separately control independent 30-second clocks, duplicate refresh, capacity eviction, announcements, and bounded step-transition cleanup. Existing skeleton baselines and all three skeleton regression gates remain unchanged.

## Interface and accessibility coverage

| Area | Test files | Main contracts |
| --- | --- | --- |
| Navigation and links | Tests under `src/components/navigation/`, plus responsive-query and theme tests | Route registry and `SmartLink` internal-route recognition, active indicator, fixed mobile dock, unified route-and-action rail order, overflow state, idle motion, five-second interaction pause and resume, responsive transitions, external-link safety, and cleanup |
| Themes | Tests under `src/components/theme/`, `src/lib/theme/`, and `src/styles/themePalette.test.ts` | Stable identifiers, visitor-facing labels, pre-hydration system resolution, live device changes, manual precedence, cross-tab synchronization, complete palette tokens, contrast, solid surface tiers, no decorative gradients/glow/blur/masks, keyboard and pointer behavior, native fade eligibility, immediate fallback, and cleanup |
| Motion | `src/components/motion/motion.test.tsx`, `src/components/motion/pageEntryStyles.test.ts`, `src/features/home/components/AnimatedRole.test.tsx` | Page-root entrance scope, reveal persistence, animation timing, static fallback, reduced motion, and cleanup |
| Footer | `src/components/layout/InteractiveBlobFooter.test.tsx`, `src/components/layout/footerStyles.test.ts` | Server fallback, route-scoped compact state, user-scroll activation, layout-shift resistance, focus safety, responsive layout, motion, and cleanup |
| Skeletons | Tests under `src/components/loading/` plus `scripts/renderRouteSkeleton.test.mjs` | Structure, busy and hidden state, route delegation, canonical header ownership, generated Experience override, body-placeholder content safety, Research footprints, and static solid styling |
| Portfolio rendering | `src/components/portfolio/portfolio.test.tsx`, `src/lib/formatting/experienceDuration.test.ts` | Home order, cards, empty states, actions, profile hierarchy, images, footer content, and inclusive Experience-duration formatting |
| Home Education disclosure | `src/features/home/components/HomeEducationDetails.test.tsx`, plus the Home Education rendering fixture | Native server output, preserved authored bullets, independent entries, empty details, animation cleanup and reversal, reduced motion, and unsupported-animation fallback |
| Research showcase | `src/features/research/components/ResearchShowcase.test.tsx`, `src/features/research/components/researchStyles.test.ts`, `src/features/research/content/researchGraphicalAbstracts.test.ts`, `src/features/research/content/researchVideos.test.ts`, `src/features/research/loading/ResearchPageSkeleton.test.tsx` | Project order, canonical-over-curated media resolution, legacy-workbook-safe fallbacks, CytoCV's abstract/divider/video stack, centered abstract-only AML and Guide Donor Scheduler media, strict local video resolution, custom-player layout, responsive behavior, resource states, audience depth, disclosure isolation, motion, and Escape behavior |
| Research video assets | `src/lib/media/researchVideoAssets.test.ts`, `src/lib/media/researchVideoPlayback.test.ts`, `src/features/research/components/ResearchVideoPreview.test.tsx` | Immutable MP4, LF-only captions, and retained visual-description transcript hashes; bounded deterministic MP4 stream metadata and WebVTT timing; native no-JavaScript controls; enhanced transport, captions, absence of transcript UI and transcript-directed error copy, metadata/error recovery, and paused timeline/settings handoff without automatic playback through the shared fitted dialog |
| Shared detail controls | `src/features/experience/components/ExperienceShowcase.test.tsx`, `src/features/experience/components/experienceStyles.test.ts` | Compact top-right selector geometry, audience state, shared disclosure semantics, responsive flow, and reduced motion |
| Shared dialogs | `src/components/overlay/ModalDialog.test.tsx`, `src/components/navigation/navigation.test.tsx`, `src/features/skills/components/PortfolioSkillShowcase.test.tsx`, `src/features/projects/components/ProjectSkillShowcase.test.tsx`, `src/features/research/components/ResearchGraphicalAbstractPreview.test.tsx` | Portal and persistent in-place lifecycle, accessible names, informative abstract alt text, inactive-wrapper accessibility, stable media identity, native-dialog failure cleanup, nested fullscreen ancestry exposure, initial focus, native media fallback, consumed Escape, fullscreen focus scope, hidden/inert control filtering, focus containment and recovery through exit, topmost stack isolation, Escape, backdrop isolation, exact scroll-lock restoration, reduced motion, rapid reopen, and trigger-focus restoration |
| Recommendations | Recommendation component, layout, and style tests under `src/components/portfolio/` | Expansion, link safety, row measurement, overflow reservation, hard clipping, and reduced motion |
| Static search metadata | `src/app/robots.test.ts`, `src/app/sitemap.test.ts` | Static metadata file syntax, approved crawler policy, canonical sitemap URL, and exact indexable route set |
| Static security contracts | `src/lib/content/security.test.ts` | No Next.js runtime endpoints, scoped Pages routing, safe structured links, responsive and motion contracts |
| Architecture import direction | `src/lib/architecture/importBoundaries.test.ts` | Direct alias and relative import policy for library and component layers, plus permitted shared dependencies |

Many accessibility assertions verify semantic roles, names, focus behavior, keyboard handling, `aria` state, and reduced-motion fallbacks. `tests/e2e/accessibility.spec.ts` adds axe scans across the eleven public routes and the theme chooser, graphical-abstract dialog, contact validation/review, Research video settings, and Experience evidence state. It remains a focused local command and is assigned through the full-plan Chromium discovery.

## Browser skeleton coverage

`tests/e2e/skeleton-alignment.spec.ts` measures resolved header Range fragments against the canonical loader ink at compact, phone, tablet, navigation-transition, and fluid desktop widths. It also covers representative wrap boundaries, the generated Experience summary override, Home overflow and its `720/721`, `860/861`, and `980/981` hero boundaries, Projects and Research detail footprints, Light and Dark, and reduced motion. Both alignment and screenshot suites use `tests/e2e/standaloneSkeletonDocument.ts` to render canonical server markup in a separate same-origin inert page with real shell attributes, compiled stylesheets, and the generated body font; they never replace React-owned DOM.

`tests/e2e/skeletons.visual.spec.ts` compares 25 reviewed Ubuntu 24.04 images with zero pixel difference. `tests/e2e/skeletons.transition.spec.ts` holds each non-Home route's first non-prefetch RSC request and asserts that the source body remains in place. Static export does not stream `loading.tsx`; the transition suite must not claim otherwise. The portable `test:e2e:priority` command runs alignment and transition semantics, while every full plan runs the visual selection in its separate Ubuntu-only visual-regression job. The `npm run test:e2e:skeletons` aggregate remains the canonical three-part command; full-plan discovery assigns all three specifications without treating the local aggregate as one workflow step.

## Browser navigation coverage

`tests/e2e/navigation.spec.ts` runs against Chromium through `playwright.config.ts`. The configuration starts an owned Next.js server on `127.0.0.1:3100` by default, captures screenshots only on failure, and retains traces for failed attempts. It never adopts a server from another worktree; set `PLAYWRIGHT_PORT` to an unused port when needed. It also verifies the explicit Next 16 smooth-scroll opt-in that preserves instant client-route scrolling while retaining smooth in-page scrolling. The browser suites fail on browser console errors, warnings, or page errors so React hydration diagnostics cannot be accepted as visual-only regressions. Their shared layout-settling helper waits for document load, fonts, and two animation frames by default because a valid media request can remain active while a rendered page is ready; geometry suites without long-lived media may explicitly add network-idle settling. The global font remains `display: swap` but does not emit a framework preload link; repeated cached-document browser tests otherwise produce a delayed unused-preload warning even though the font is available through the generated stylesheet.

The press-feedback case waits for layout and page entrance motion, then checks that the real mouse position hits the link before pressing in both motion modes; it checks the immediate pseudo-element scale, stable target geometry and transform, and release.

The suite verifies the fixed bottom dock at 320, 390, and 768 CSS pixels; a viewport-bounded rail whose intentionally wider route/action content remains reachable by horizontal scrolling; canonical route links followed by social and theme actions in one moving rail; native overflow with hard clipping; viewport-bottom persistence while the document scrolls; upward unclipped theme placement; document-level overflow protection; initial idle drift; five-second interaction pause and resume from the current position; and the reduced-motion fallback. Static availability cases request reduced motion before navigation so automatic drift cannot race their viewport assertions; the separate regular-motion case installs Playwright's page clock before navigation and advances the actual idle and interaction timers, proving that the rail remains paused through 4.9 seconds and resumes at its five-second deadline without depending on host wall-clock scheduling. It also verifies dark and light device preference changes, manual My mode precedence, returning to System without a stored override, representative opaque backgrounds without gradients or glow in every manual palette, and the hydrated palette fade boundary: initial selection stays immediate, later eligible choices use one native transition, and reduced motion applies the next palette immediately without moving the open control. The reusable `tests/e2e/themePreference.ts` helper establishes all-palette coverage through the supported pre-hydration `portfolio-theme` preference or the hydrated chooser; it never mutates `html[data-theme]` directly. A desktop case protects the sticky top header, identity, route list, and compact-on-scroll behavior. Route-level cases verify that every registered resolved page receives the body entrance while the shared header and footer do not, that same-document client navigation mounts a fresh animated page root, and that reduced motion removes the entrance. Current Work and Home Experience metadata expectations are derived from the generated snapshot used by that run, so valid workbook changes can add or omit date and location rows without hiding a rendered-data regression; deterministic component fixtures retain exact two-row metadata and ordering coverage. Unit and style-contract coverage keeps route skeleton roots separate from the resolved page selector.

## Browser footer coverage

`tests/e2e/footer.spec.ts` records semantic footer mutations and painted animation frames. It verifies that every registered page and the not-found route remain compact through hydration and layout settlement, and that expanded state never carries into a client-side route transition. It also covers restored deep scroll positions and confirms that expansion occurs only after real downward wheel input reaches the reserved runway.

Home cases in `tests/e2e/navigation.spec.ts` verify immediate rail startup with the five-second interaction pause, concise summaries, hidden Project skills, single-row skill geometry and dialog operation at 320/390/720px, the `721–980px` greeting/profile/details order with adjacent portrait/contact columns, 44px contact rows, dock clearance, no document overflow, `860/861` content-density restoration, desktop preservation at `981/1280px`, and first-sentence recommendation disclosure on both Home and Recommendations. Education cases derive the expected institutions and bullets from the generated snapshot and verify the compact disclosure, keyboard operation, palette states, natural-flow expansion, interrupted animation, and reduced motion at desktop and phone widths. These cases run through the full-plan Chromium functional discovery.

Verify Home Education without JavaScript against the built static export as well as component output: academic metadata stays visible, each populated entry exposes its native disclosure, and opening it reveals the complete authored bullet list. A component server-rendering assertion alone cannot establish that a streamed route boundary remains visible without scripting.

## Browser recommendation coverage

`tests/e2e/recommendations.spec.ts` samples every desktop recommendation slot across the full expand and collapse transition. It protects compact-height caching and each row's offset within the recommendation list during explicit collapse, outside-pointer dismissal, cross-card focus, and direct card switching, so unrelated shell movement cannot be mistaken for a grid regression. It derives Home and detail verification destinations from the generated content, checks all palettes for the semantic badge color, shield inheritance, safe destinations, hover/focus geometry, and phone wrapping. Responsive cases preserve natural document flow, while keyboard and reduced-motion cases protect accessible dismissal and transition fallbacks.

Pull-request runs use the checked-in recommendation templates and exercise every scenario. Deploy candidates use validated workbook content, so the suite selects expandable cards by capability, derives counts and row geometry at runtime, and skips only a scenario whose valid content shape cannot exhibit that contract. An empty recommendation collection must still render its configured empty state.

## Browser experience and research coverage

`tests/e2e/experience.spec.ts` protects the shared detail-level control on the Experience route: it verifies the overview-to-technical switch, 44 CSS-pixel mode-button targets, scoped live status, route-wide disclosure exclusivity, Escape and outside dismissal, compact desktop control placement, small-screen flow, breakpoints, palette surfaces, and reduced-motion transitions. It checks rendered employer marks on Home and Experience for an unframed, unclipped footprint at desktop and mobile widths in every palette. The cross-browser test in `critical-quality.spec.ts` samples the SIO emblem’s rendered pixels when the selected palette differs from the operating system preference. It tabs through the named desktop panel body, verifies keyboard scrolling and Escape focus restoration, then reaches a covered next summary with the keyboard. Frame samples cover opening, closing, direct switching, and rapid reopen while summary rows, resources, and following cards remain fixed above `980px`; at `980px` the same content grows in natural flow. Its connected-surface checks use each palette and the glass-effects fallback to confirm the final evidence row keeps a seam-free opaque summary/panel connection, painted outline, keyboard focus ring, and close-state geometry. It derives cards, metadata rows, and disclosures from the generated content snapshot used by the rendered page, asserting date-before-location geometry whenever both valid fields render and the explicit empty state when the workbook has no experience entries. Deterministic component fixtures retain the exact authored template-role checks. When an expandable card exists, its focused-scroll regression opens a disclosure, moves the pointer away without blurring the control, proves downward and upward scrolling, and confirms the expanded card retains its resting transform and shadow in My mode, Light, and Dark.

The shared `tests/e2e/generatedContent.ts` reader validates the on-disk generated snapshot before selectors derive browser expectations; it does not fetch content or import the application’s server-only loader. The outline-motion sampler retains the partially open frame as the start of an immediate reversal, preserving the observed boundary even when a busy runner completes that shortened close before the next animation frame. Geometry, complementary opacity, scale progression, and completed-state assertions remain enforced.

`tests/e2e/research.spec.ts` applies the same browser-level detail contracts, including 44 CSS-pixel mode-button and resource targets, to the Research redesign while checking its alternating visual/content rows. Pull-request runs generate the checked-in template content before the suite executes; main and develop pushes use the validated live workbook snapshot instead. The browser test discovers rendered cards and expandable disclosures rather than relying on titles or prose. It asserts the explicit empty state when no projects render; otherwise it checks order labels, authored organization-logo accessibility, unavailable-resource semantics, route-wide overlay selection, Escape and outside dismissal, named keyboard-scrollable panel bodies, desktop alternation, outer visual-column clipping, narrow-screen stacking without horizontal overflow, palette surfaces, reduced-motion fallbacks, and the same all-palette focused-scroll elevation contract when the rendered content provides an expandable project. Its shared connected-surface checks cover the final evidence row in every palette and the glass-effects fallback, including the open-to-closing connection and the `981/980` overlay boundary after the panel transition settles. Frame samples preserve normal-flow rows, resources, and later projects throughout every desktop panel direction, direct switch, and rapid reopen, while the `981/980` boundary switches only the panel from absolute layering to normal flow. Media-shape coverage identifies the three established project IDs: CytoCV must remain abstract first, divider, then video in two equal desktop rows; AML and Guide Donor Scheduler must each expose exactly one full-height, vertically centered, `32rem`-capped abstract wrapper above `920px` and intrinsic natural height at or below it. Removed explainer scenes, playback controls, transcript links, and transcript-directed copy must remain absent. Graphical-abstract coverage verifies intrinsic loading and uncropped containment, Enter and Space activation, Tab and Shift+Tab focus containment, close/Escape/backdrop dismissal, exact focus and scroll-lock restoration, rapid reopen, solid surfaces in every palette, `921/920` and `621/620` breakpoint behavior, and viewport fit at `1280x600` and `320x568`. The CytoCV video coverage verifies enhanced controls, real browser playback, captions, hover/leave fades, center-control geometry and the compact-caption collision fallback, split action-group placement, inset and constrained enlarged/fullscreen bars, keyboard and touch access, an expanding inline volume range, hierarchical speed settings, nested Escape, fullscreen, action containment, and no document overflow. Component server-rendering assertions protect native controls and captions before hydration while proving the transcript remains unlinked. Validate the complete no-JavaScript page against the built static export; Next.js can export streamed loading boundaries that need JavaScript, so the app-supplied route-specific `noscript` fallback must expose one visible Research heading, all abstracts, captions, and the native CytoCV player without a transcript link. Check native keyboard playback against a static server with media range support. Media dialogs retain measurable outside gutters and the 84dvh frame limit across short desktop and mobile sizes; their frames remain solid in Navy, Light, and Dark. Deterministic component tests also cover delayed inert-root blur during pointer-open, keyboard-driven speed settings and subsequent focus-away dismissal. Deterministic component tests cover paused inline-to-modal and modal-to-inline timeline/settings handoffs and verify no automatic `play()` calls. Research skeleton alignment compares the CytoCV stack and single centered-abstract footprints separately rather than equating inert video placeholders with the enhanced toolbar action count. Intentional Research skeleton geometry changes require reviewed Ubuntu 24.04 desktop and mobile baseline replacements; the viewport matrix and total baseline count remain unchanged. Both browser commands run in Chromium after the shared browser installation step in CI.

### Mobile Research video coverage

The mobile video cases in `research.spec.ts` and `research-mobile-video.spec.ts` run in the normal Chromium Research suite and through the narrowly scoped `webkit-mobile` project. Run `npx playwright install webkit` followed by `npm run test:e2e:research:webkit` for the second engine; existing priority and skeleton scripts keep their Chromium selection. These cases exercise 320, 390, 420, 421, and 440 CSS-pixel widths, short landscape, and orientation changes. They cover captions near the contained picture, both control states, long cues, identical lower/raised typography, settings and volume expansion, themes, and accessibility display preferences. Settings coverage samples root-to-speed-to-Back transitions in inline, popup, and fullscreen presentation, preserving stable width while the active view determines height; it checks clipped transition layers, real constrained vertical scrolling, keyboard reachability, and document-level horizontal containment.

For a first-attempt stability check, run `npm run test:e2e:research:webkit -- --repeat-each=3 --retries=0`. The mobile settings tests position the player before clicking or tapping and check that the menu is open before measuring it. Playwright’s automatic scrolling can move a control away from the pointer while the document is smooth-scrolling.

Desktop hover checks center the player and move the mouse within it with automatic scrolling disabled. This keeps the pointer over the player while the controls fade in and lets the test distinguish idle dismissal from pointer exit. The playback-speed case starts a smooth scroll, waits for the document to settle around player positioning and clicks the gear without another automatic scroll. After the menu enters, it centers the player again before measuring the pointer path. The mouse must reach the speed row in ten steps and the row must actually be hovered before the keyboard focus checks. A separate touch case exercises smooth scrolling and opens the enlarged player with real taps.

Fullscreen fallback coverage disables or rejects container fullscreen to exercise the shared in-place dialog. It verifies that the same video node and playback settings survive entry and exit, that inactive wrappers keep a self-contained inline-player name without modal state or focusability, and that fullscreen inside an enlarged popup remains accessible while its ancestor loses topmost status. Nested Escape, focus restoration, scroll locks, caption toggles, and native/picture-in-picture handoffs retain their separate contracts. Use normal-motion tests for caption transition timing and reduced-motion tests for immediate final states.

Desktop WebKit with a mobile viewport is not physical iPhone Safari. Record a device check separately for Safari chrome, safe areas, rotation, and ongoing playback; if hardware is unavailable, report that check as pending rather than claiming device validation. The normal enlarged popup retains its fitted frame, while the site fullscreen fallback fills the available webpage viewport. See the [mobile caption review captures](evidence/mobile-video-captions/README.md) for the starting behavior and corrected layouts.

## Projects gallery coverage

`ProjectShowcase.test.tsx` protects known preview resolution, reviewed desktop and narrow source metadata, website-frame fit versus Clair containment, unknown-ID fallback, release-before-source action classification, preview priority, independent switcher state, scoped keyboard operation, inert inactive panels, server preview output, the inline summary attribution and its safe LinkedIn destination, and the native linked disclosure. Content selection tests protect the ranked five-row template and Compliance/NotePal/Tergion Home highlights without constraining a valid older workbook to five rows.

`tests/e2e/projects.spec.ts` runs in the portable priority Chromium gate. It checks the three palettes; the `320px`, `390px`, `720/721px`, and `980/981px` boundaries; responsive picture selection; website-frame cover and Clair containment; top-right badge clearance; centered constant-width padded controls; inset footer dividers; linked summary attribution; shared desktop header/visual/footer alignment; readable diagrams; independent inert switcher panels; hover/focus outlines; and stable card/action geometry. Normal-motion samples protect the `520ms` `rotateY(0deg)` to `rotateY(-180deg)` flip and an interrupted reversal from its current presentation. Reduced motion switches immediately and removes the media lift. Home and Projects skeleton alignment remains generated-content driven; Linux screenshots use controlled local-template records. Preserve zero-difference comparison and all three skeleton checks.

The mobile project cases also run through the narrow WebKit selection. After installing WebKit, run `npm run test:e2e:projects:webkit`; this covers the two 3D faces, responsive images, focus outline, and immediate reduced-motion state on the configured iPhone viewport. That emulation supplements, but does not replace, a physical Safari review when one is required.

The Chromium painted-preview check compares the displayed screenshot with the selected source image, independently of ARIA and transform state. For WebKit, also inspect the native browser window: its screenshot API can paint a mirrored reverse face despite correct native compositing, as reproduced with a minimal standalone flip and described in [Playwright issue 21620](https://github.com/microsoft/playwright/issues/21620). Do not add visibility timers, remove clipping, or change production motion to conceal that capture limitation. The [preview evidence](evidence/project-previews/README.md) includes native-window checks of both faces.

The accessibility suite also scans all open architecture faces. The sealed-export browser suite opens every authored known-project Architecture disclosure without JavaScript at 320px, checks component text containment, and verifies source links when available. After `build:generated`, verify `/projects` without JavaScript against the exported site: one visible Projects heading, authored cards and source/demo links, loaded responsive website previews or the supplied/natively rendered alternatives, and usable native Architecture disclosures. A component SSR assertion alone does not establish that streamed route boundaries are accessible without JavaScript.

## Deployment automation coverage

| Test | What it verifies |
| --- | --- |
| `scripts/packageScripts.test.mjs` | Node and tool pins, workflow triggers, candidate admission, job graph, permissions, heartbeat boundaries, and deployment wiring |
| `scripts/security/installPinnedTool.test.mjs`, `scripts/security/securityScans.test.mjs`, and `scripts/security/checkSarif.test.mjs` | Checksum-pinned tool admission with approved credential-free redirects, bounded streamed downloads, digest verification and exclusive no-follow staging, temporary scanner-report handling, suppression parsing, and fail-closed CodeQL SARIF parsing. Local tests use fixtures; the pinned Linux scanner binaries execute on the Ubuntu hosted jobs. |
| `scripts/ci/plan.test.mjs`, `snapshot.test.mjs`, `receipts.test.mjs`, and `gate.test.mjs` | Candidate/plan parsing, immutable producer artifacts, browser assignments, source-security receipts, no-op decisions, and complete acceptance evidence |
| `scripts/ci/runner.test.mjs` and `deployment.test.mjs` | Local Git snapshot restoration, original-producer reruns, sealed release identity, pinned Wrangler JSONL, D1 binding admission, deployment ordering, archive mutation, and smoke failure paths through injected providers |
| `scripts/checkDeployedContent.test.mjs` | Deployed identity comparison and post-deployment sealed-root bytes, effective static headers, metadata cache controls, manifest, and contact-method/header smoke contracts |
| Release and artifact tests under `scripts/release/` plus `scripts/artifactIntegrity.mjs` | Accepted build input, sealed-package, Function/runtime, SBOM, manifest, and tamper rejection contracts |
| `scripts/quality/recoveryDrill.test.mjs` | Credential-free local Wrangler D1 export, fresh `0001`–`0003` migration, and pseudonymous reservation restore; v2 sealed-envelope tamper rejection and restoration without collector files |
| `scripts/localAutomation.test.mjs` | Project discovery, environment copy safety, dependency-state hashing, stale content, and port selection |
| `scripts/permanentBranchRuleset.test.mjs` | Strict tracked permanent-branch ruleset validator, including rejected scope, enforcement, bypass, and protection changes; also required by offline infrastructure acceptance |

These tests execute local contracts and injected provider boundaries. They do not establish a hosted GitHub Actions run, attestation service, Cloudflare deployment, D1 migration, or external environment configuration. Hosted validation remains pending for the reconciled workflow.

## CI quality gates

The [CircleCI validation pipeline](CIRCLECI.md) provides change-aware tests for eligible PRs. Run `npm run test:circleci` for its provider and selection contracts. GitHub runs full native application tests for changes to CI, dependencies, shared modules, tests, content or other paths outside the allowlist.

`resolve-candidate` rejects ineligible event and workflow references before checkout, then resolves one immutable candidate. `prepare-content` produces either an obsolete, unchanged, or full plan. Full plans restore the same snapshot in every application job. `security-tools`, `history-secrets`, `workflow-security`, `dependency-audit`, `codeql`, and `infrastructure` are source-only jobs with independent receipts; they run even when application work is skipped. `dependency-review` is source-only and applies to pull requests.

### Pull requests

Pull requests targeting `main` or `develop`:

1. Generate validated template content without workbook or Cloudflare credentials.
2. Run documentation integrity, lint and type checking through the selected provider. Native and feature plans also run the complete Vitest suite. GitHub audits locked dependencies for every PR.
3. Run the assigned browser coverage. Full native plans include both functional Chromium shards, Linux visuals, Firefox critical, WebKit critical and mobile WebKit. Targeted CircleCI plans include affected Chromium specs and Linux visuals, with cross-browser coverage for Projects and Research. Documentation-only plans omit browser execution.
4. Build once from the accepted template snapshot, seal the candidate with configuration, migrations, manifest, and SBOM, scan that exact sealed directory with the pinned Gitleaks binary before artifact upload, then validate the exact static export and compiled runtime. The sealed Pages check verifies visible route content and footer links without JavaScript, native Projects disclosures and Research media, and, after hydration, a theme change, client navigation, and absence of CSP errors.
5. Run actionlint, Git-history/workflow scans, CodeQL security-extended analysis, and dependency review; `verify` checks the exact native receipts and any selected CircleCI evidence.
6. Stop before deployment, signing, migration, or provider access.

### Pushes, schedules, and manual runs

`main` and `develop` pushes use one strict remote workbook snapshot, then follow the same full application and source-security path. A green `verify` result may deploy `main` to production or `develop` to preview.

Scheduled and non-forced manual runs prepare the strict snapshot and compare a validated deployed identity before application work. A proven unchanged candidate or obsolete branch revision skips application jobs, packaging, and deployment, but source-security jobs and their receipts remain required. A forced manual run selects a full plan after preparation.

### Acceptance, diagnostics, and deployment boundary

Source-integrity checkpoints compare HEAD, index, and working tree independently and reject nonignored untracked inputs; only snapshot-verified generated JSON is allowed during content preparation and restoration. They detect persistent changes at checkpoints, not transient subprocess modifications. A mismatch requires a clean candidate and a full affected rerun.

`verify` reads current-run result states and immutable original-producer evidence. It refuses stale, missing, expired, substituted, ambiguous, or rerun-mismatched inputs; it does not substitute a previous green job or regenerated snapshot. Browser failure diagnostics are separate from acceptance evidence and do not authorize a release.

The conditional deploy job restores the sealed candidate and verifies its archive digest, writes GitHub provenance and SBOM attestations, then performs one bounded credential-safe Pages-project GET that admits only the reviewed Direct Upload account/project/subdomain/production branch. The deployment command verifies the attestations before D1 migration or upload, serializes each target with a non-cancelling lock, rechecks branch freshness around D1 migration, parses only the expected pinned-Wrangler deployment records, then smokes the unique returned host and the stable assigned host. No workflow `environment` setting is activated by this repository configuration; approvals, secrets, deployment protection, branch rules, and provider controls remain external evidence.

The current source and local contracts specify this behavior; they do not claim a completed hosted run or active provider configuration.

## Post-deployment smoke tests

The deploy job first runs the same smoke contract against the unique host returned by Wrangler, then against the stable assigned-domain alias. It verifies sealed root HTML bytes, effective static CSP and common security headers, exact content and commit metadata with no-store/Pragma headers, exact artifact-manifest equality with the same cache controls, and the exact HTTP `405` JSON plus no-store, restrictive CSP, permissions, transport, framing, referrer and nosniff headers for `GET` requests to both contact Functions.

It does not test:

- Every static route.
- The custom domain.
- Valid contact POST requests.
- Turnstile completion.
- D1 migration or reservation behavior.
- Mail-domain DNS results.
- Resend delivery.
- WAF behavior.
- Browser layout or interaction against the deployed URL. The pre-deployment Playwright suite runs against the exact source candidate through Next.js development mode; the separate `export-check` validates the restored sealed static export and compiled runtime locally, but is not deployed-browser evidence.

See [Deployment](../operations/DEPLOYMENT.md#exact-automated-smoke-scope) and [Operations](../operations/OPERATIONS.md#post-deployment-verification) for the automated and manual boundaries.

## Running targeted tests

Run one file:

```bash
npx --no-install vitest run scripts/packageScripts.test.mjs
```

Run a related group:

```bash
npx --no-install vitest run functions/api/contact.test.ts functions/api/contact/verify.test.ts
```

Run the focused interaction layers:

```bash
npx playwright install chromium
npm run verify:priority
```

Run the local complete Vitest plus Chromium aggregate on Ubuntu 24.04, after installing Chromium. Checked-in full CI separately requires Firefox critical, WebKit critical, and WebKit mobile evidence:

```bash
npx playwright install chromium
npm run verify:full
```

Use `--reporter=dot` for compact output or the default reporter for individual test names.

## Adding or changing tests

When behavior changes:

1. Update the closest unit or component contract.
2. Add an integration test when data crosses a boundary such as workbook parsing, Function validation, or artifact transfer.
3. Add or update a Playwright case when responsive geometry, native browser scrolling, fixed positioning, or cross-component interaction is the contract under test.
4. Update workflow contract tests when a CI trigger, condition, permission, action, command, artifact, or environment variable changes.
5. Update documentation and its cross-links in the same change.
6. Run the targeted tests first, then `npm run verify:priority`; run `npm run verify:full` on Ubuntu 24.04 for the local Vitest plus Chromium aggregate. It does not replace checked-in Firefox critical, WebKit critical, WebKit mobile, or Linux visual evidence.

Avoid snapshot tests that hide semantic changes. Prefer explicit assertions for user-visible text, accessibility state, response contracts, validation errors, and integrity metadata.

## Current limitations

- No coverage percentage is generated or enforced.
- The full CI browser matrix runs two Chromium functional shards with axe in its discovered functional suite, a separate Linux visual selection, Firefox critical, WebKit critical, and WebKit mobile Research/Projects coverage. It uses local contact fixtures; WebKit emulation does not replace a physical iPhone Safari check when one is required, and neither proves a live security provider, D1 binding, delivery service, or mailbox.
- No automated Lighthouse or Core Web Vitals measurement runs in CI. The local payload command enforces reviewed static gzip limits after a generated build.
- Workers emulator integration runs through the unit suite against local workerd and Miniflare fixtures; it is not evidence of a deployed runtime.
- No automated live contact delivery test is performed.
- CI covers one Linux and Node-major configuration. Local `verify:full` on another operating system cannot replace the required Ubuntu 24.04 visual comparison.
- Remote D1 binding and migration state, external WAF, DNS, TLS, provider-secret, and branch-protection state are not testable from the repository.

These are explicit boundaries, not implied guarantees. Use the manual checks in [Operations](../operations/OPERATIONS.md) when the release risk reaches beyond the automated suite.

## Feature ownership and progressive enhancement

The priority selector includes feature directories, the neutral import-graph contract, and shared route-fallback tests. Its required-file discovery protects relocated tests from silently dropping out of the gate. The import graph resolves TypeScript aliases, relative edges, type imports, re-exports, and dynamic imports, rejecting cycles and undocumented cross-feature directions.

`tests/e2e/progressiveEnhancement.spec.ts` checks every public route with JavaScript disabled, native Research controls, and footer navigation. Run it against the static export as well as the portable development server when changing segment fallbacks. The sealed-export suite also aborts actual application script requests with JavaScript enabled, operates the native controls, and separately interrupts an individual feature bundle while shared scripts load. Its delayed-hydration case checks a disclosure opened before scripts arrive. The missing-IntersectionObserver case protects readable content when browser enhancement is unavailable. CSS ownership changes preserve selector conditions and declarations; direct skeleton alignment and the independent 25-image Linux comparison remain required.
