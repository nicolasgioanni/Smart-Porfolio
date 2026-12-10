# Project structure

Smart Portfolio separates static application code, build-time content, isolated runtime contact handling, deployment automation, and documentation. This guide identifies each boundary and the primary location for common changes.

## Repository map

```text
Smart-Porfolio/
|-- .agents/
|   |-- knowledge/SYSTEM_DECISIONS.md
|   `-- skills/                  # six focused specialists
|-- .github/
|   |-- rulesets/
|   `-- workflows/
|-- docs/
|-- functions/
|   |-- _shared/
|   |   |-- contact.ts
|   |   |-- contact/
|   |   |   |-- base64url.ts
|   |   |   |-- config.ts
|   |   |   |-- contracts.ts
|   |   |   |-- delivery.ts
|   |   |   |-- dns.ts
|   |   |   |-- payload.ts
|   |   |   |-- request.ts
|   |   |   |-- reservation.ts
|   |   |   |-- ticket.ts
|   |   |   |-- transport.ts
|   |   |   `-- turnstile.ts
|   |   |   `-- values.ts
|   `-- api/
|       |-- contact.ts
|       `-- contact/verify.ts
|-- infra/                       # inactive Terraform ownership preparation
|-- migrations/
|   |-- 0001_contact_rate_reservations.sql
|   |-- 0002_contact_payload_fingerprint.sql
|   `-- 0003_contact_delivery_rendering.sql
|-- public/
|   |-- _headers
|   |-- _routes.json
|   |-- favicon.ico
|   |-- favicon/
|   `-- images/
|-- scripts/
|   |-- fetchPortfolioContent.ts
|   |-- lib/
|   |-- ci/                      # candidate, snapshot, receipt, and gate contracts
|   |-- release/                 # packaging, CSP, runtime, and integrity
|   |-- security/                # independent security scans and evidence
|   |-- artifactIntegrity.mjs
|   |-- checkDeployedContent.mjs
|   |-- nextBuildAdapter.mjs
|   |-- normalizeNextStaticExport.mjs
|   |-- writeContentVersion.mjs
|   `-- local automation and tests
|-- tests/
|   `-- e2e/
|-- src/
|   |-- app/
|   |-- components/
|   |-- features/
|   |-- content/
|   |   |-- generated/
|   |   `-- templates/
|   |-- lib/
|   |   `-- contact/validation.ts
|   `-- styles/
|-- next.config.mjs
|-- package.json
|-- playwright.config.ts
|-- playwright.ci.config.ts
|-- playwright.release.config.ts
|-- vitest.config.ts
`-- wrangler.jsonc
```

## Top-level responsibilities

| Location | Responsibility |
| --- | --- |
| `.circleci/config.yml`, `scripts/circleci/` | PR test selection, browser assignments and receipt acceptance. GitHub independently validates eligible CircleCI runs against the merge candidate and expected pipeline configuration. See [CircleCI validation](../quality/CIRCLECI.md). |
| `.github/workflows/ci.yml` | Candidate selection, content generation, verification, artifact transfer, Cloudflare Direct Upload, smoke tests, and schedule heartbeat. |
| `.github/workflows/circleci-verification.yml` | Manual diagnostic check of an exact CircleCI workflow and commit. |
| `.agents/` | Six repository specialists and compact system decisions; select the relevant skill in the [agent workflow](../development/AGENT_WORKFLOW.md#select-the-smallest-relevant-guidance). |
| `.github/rulesets/` | Tracked permanent-branch ruleset intent; live GitHub state requires separate verification. |
| `infra/` | Inactive Terraform ownership preparation, mock plans, and saved-plan review; see [infrastructure ownership](../../infra/README.md). |
| `docs/` | Guides, references, checklists, and README assets. |
| `functions/` | Cloudflare Pages Functions for contact verification and delivery. `functions/_shared/contact.ts` is the stable public facade; focused modules under `functions/_shared/contact/` own configuration, request parsing, provider verification, domain checks, D1 reservations, signed tickets, and delivery. These are not Next.js route handlers. |
| `migrations/` | Append-only Cloudflare D1 schema changes applied before the corresponding Pages deployment. |
| `public/` | Public images, favicons, Pages security headers, and the exact Function route allowlist copied into the static export. |
| `scripts/` | Content ingestion and local automation; `ci/`, `release/`, and `security/` own the corresponding evidence, artifact, and scan contracts. |
| `tests/e2e/` | Playwright Chromium regressions for deterministic skeleton alignment, inert visual fixtures, and transitions; responsive navigation; recommendation overlays; Projects visual views; Experience and Research detail behavior; and footer first-render, route, restoration, and scroll behavior. |
| `src/` | Next.js routes, React components, typed content, selectors, validation, theme helpers, and CSS. |
| `next.config.mjs` | Static export and unoptimized image configuration. |
| `package.json` | Supported Node.js range, dependencies, and executable project commands. |
| `playwright*.config.ts` | Local browser projects, CI partitioning, and sealed static-export browser verification. |
| `wrangler.jsonc` | Pages output directory plus reviewed production and preview runtime variables and isolated D1 bindings. Encrypted secrets are configured outside the repository. |

## Documented application routes

Every route under `src/app/` is compatible with the Next.js static export. Client components hydrate only the interactions used by a page or by the shared shell. The table enumerates the visitor routes.

| Route | Source | Role | Primary navigation |
| --- | --- | --- | --- |
| `/` | `src/app/(home)/page.tsx` | Profile and portfolio overview | Yes |
| `/experience` | `src/app/experience/page.tsx` | Two-depth, expandable experience showcase | Yes |
| `/research` | `src/app/research/page.tsx` | Two-depth, alternating visual research showcase | Yes |
| `/projects` | `src/app/projects/page.tsx` | Concise project gallery with independent Preview and Architecture views | Yes |
| `/recommendations` | `src/app/recommendations/page.tsx` | Recommendation list or configured empty state | Conditional |
| `/resume` | `src/app/resume/page.tsx` | Private resume request instructions without a published file | Yes |
| `/contact` | `src/app/contact/page.tsx` | Static form shell that calls the isolated contact Functions | No, footer only |
| `/contact-terms` | `src/app/contact-terms/page.tsx` | Contact and communication terms | No, footer only |
| `/privacy` | `src/app/privacy/page.tsx` | Privacy notice | No, footer only |
| `/terms` | `src/app/terms/page.tsx` | Terms and accuracy notice | No, footer only |
| `/security` | `src/app/security/page.tsx` | Security and responsible disclosure notice | No, footer only |

The recommendation route and navigation item remain discoverable only when recommendation settings and content permit them. The Contact page is marked `noindex` in route metadata. See [Architecture](ARCHITECTURE.md) for the static and runtime boundary.

## Application composition

### Layout and navigation

`src/app/layout.tsx` loads generated content, resolves the server fallback theme, installs the pre-hydration system-preference script, creates metadata, and renders `SiteShell`. The shell composes the desktop top header or mobile bottom dock, route content, and progressive footer.

Route layouts own their no-JavaScript content. Home reuses its selected sections and presents skill details as native disclosures. Experience and Research render both narrative depths through the shared `StaticNarrative` component. Experience passes the same workbook records to its server-rendered fallback and enhanced view so Next can reuse those records in the route payload. Recommendations share the quote-link renderer between static and expandable text. The exported-site tests exercise these paths with JavaScript disabled.

- `src/components/layout/` owns page containers, header and footer composition, profile preview, and structural primitives.
- `src/lib/routing/siteRoutes.ts` owns the canonical route registry. `src/components/navigation/` owns desktop and mobile navigation, external-link handling, active-route state, and social links.
- `src/components/overlay/` owns reusable modal lifecycle, focus management, dismissal, and background-scroll locking, with portal rendering by default and an opt-in persistent in-place native-dialog presentation.
- `src/components/theme/` and `src/lib/theme/` own pre-hydration and live system resolution, manual override persistence, cross-tab synchronization, and the theme disclosure.

### Portfolio components

`src/features/` owns domain presentation: `home/`, `experience/`, `projects/`, `research/`, `recommendations/`, `skills/`, `legal/`, `contact/`, and `resume/`. Components, domain selectors, loading compositions, tests, and styles live with their feature. `src/components/portfolio/shared/` retains neutral display and disclosure primitives. Home owns its section order, native education disclosures, profile content, and project/research highlights; Skills owns the reusable skill presentation consumed by Home and Projects. Shared visibility, sorting, header-link selection, route eligibility, and formatting stay under `src/lib/`.

`src/features/research/` owns the Research feature vertically: route components, media resolvers and selectors, loading composition, and `research.css`. `components/ResearchGraphicalAbstractPreview.tsx` owns Research thumbnails; `ResearchVideoPreview.tsx` coordinates inline/enlarged playback handoff. Both use the feature's `ResearchMediaDialog.tsx` over the shared modal lifecycle. `ResearchVideoPlayer.tsx` owns the progressively enhanced player, browser caption cues, responsive controls, measured mobile caption placement, and container-fullscreen requests. `ResearchVideoPreview` hosts the persistent in-place fullscreen wrappers and owns the separate paused inline/enlarged handoff. Fullscreen preserves the media element; the shared `ModalDialog` owns its fallback lifecycle. The Research segment supplies the no-JavaScript showcase through the neutral fallback wrapper; `SiteShell` never imports feature modules.

Focused client behavior includes the configured role rotation, modal media and skills dialogs, recommendation measurement and expansion, optional scroll reveals, and the shared shell interactions. Content rendering remains server-generated. Modal consumers provide their content and geometry while `src/components/overlay/ModalDialog.tsx` provides the common accessible interaction contract.

`src/features/projects/` owns gallery presentation, loading profiles, action and preview selectors, and `projects.css`. `ProjectVisualTabs.tsx` owns each gallery card's small client boundary. Its server-compatible preview/link components support `ProjectStaticVisual` for static fallback. `ProjectDiagram.tsx` renders readable HTML steps and native SVG geometry, while `LeetNotesPreview.tsx` renders the native sheet-to-files preview. `src/features/home/components/HomeFeaturedProjects.tsx` supplies the Home highlight slot and consumes the Projects contracts. `selectors/projectVisualRegistry.ts` owns the five established preview definitions and badges; `projectActions.ts` shares source-first action selection with feature loading profiles. Published preview assets retain their workbook-compatible paths under `public/images/projects/`; [Project showcase content](../content/PROJECT_SHOWCASE.md) records provenance and the workbook handoff.

### Import graph boundary

`eslint.config.mjs` enforces direct import direction for both alias and relative specifiers. Files under `src/lib/` cannot import `src/components` or `src/features`; production files under `src/components/` cannot import feature modules, generated content, Cloudflare Functions, or scripts. Shared components receive feature composition through props and generated content through supported app and library boundaries. `src/lib/architecture/importBoundaries.test.ts` also resolves source edges through the installed TypeScript configuration, including aliases, relative imports, type imports, re-exports, and literal dynamic imports. It rejects unresolved edges, ambiguous dynamic imports, and cycles. The only cross-feature directions are Home to Experience, Projects, Research, Recommendations, or Skills, and Projects to Skills. Tests and deliberate negative fixtures are excluded from the production graph; fixture cases prove rejection behavior. Routes retain the composition boundary.

### Surface and loading primitives

`src/components/glass/` owns reusable solid surfaces, cards, controls, links, chips, dividers, and blobs. `src/components/loading/` owns shared skeleton primitives, while `src/app/RouteSkeleton.tsx` owns cross-feature route delegation and each feature owns its loading composition. `RouteHeaderSkeleton` retains the shared intrinsic header ink. Components consume semantic values from `src/styles/` or their owning feature style sheet rather than defining theme colors locally.

Shared dialog lifecycle and transition state live in `src/components/overlay/ModalDialog.tsx` and `src/styles/dialog.css`. Consumer style sheets define only domain-specific backdrop color, frame size, and internal presentation.

`src/lib/contact/validation.ts` owns environment-independent contact field limits and grammar. The browser uses it for immediate feedback, while the Pages Functions import the same rules and still enforce them independently at the delivery boundary.

`tests/e2e/standaloneSkeletonDocument.ts` owns the inert same-origin HTML shell and stylesheet/font readiness used by direct skeleton alignment and Linux screenshot comparison. Browser tests must use that helper instead of replacing nodes inside the hydrated application tree.

## Content system

| Location | Responsibility |
| --- | --- |
| `src/content/types.ts` | Generated content and UI-facing TypeScript contracts. |
| `src/content/templates/` | Nine checked-in public-sheet templates plus the required header-only `resume.csv` compatibility template. |
| `src/content/generated/portfolio.generated.json` | Current generated development snapshot consumed by the application. It is an output, not the authoring source. |
| `src/lib/csv/` | CSV parsing. |
| `src/lib/content/normalizePortfolioContent.ts` | Conversion from source rows to typed content. |
| `src/lib/content/validatePortfolioContent.ts` | Required values, references, URLs, and cross-field invariants. |
| `src/features/home/content/selectHomeContent.ts` | Home ordering, limits, links, skill grouping, and assembled Home content. |
| `src/lib/content/selectVisibleContent.ts` | Shared Home explicit-visibility, featured, then all-items fallback and item-limit resolution. |
| Feature `content/select*DetailContent.ts` modules | Project, Experience, and Research detail ordering. Home selects education through `selectHomeContent.ts`. |
| `src/features/recommendations/content/` | Recommendation selection, excerpts, and verification destinations. |
| `src/lib/content/shouldShowRecommendationsRoute.ts` and `selectHeaderLinks.ts` | Neutral navigation visibility and header-link selection. |
| `src/lib/formatting/` | Reusable dates, education labels, and Experience-duration formatting. |
| `src/lib/content/routeHeaderContent.ts` | Exhaustive canonical route-header registry and the sole generated Experience summary resolver shared by resolved pages and loaders. |
| `src/features/research/content/` | Research detail selection, narratives, graphical-abstract resolution, and video resolution. |
| `scripts/fetchPortfolioContent.ts` | Source-mode selection, anonymous workbook fetch, timeout and byte-cap enforcement, generated-file I/O, and command output. |
| `scripts/lib/workbookArchive.ts` | XLSX resolved archive-entry and streamed decoded-byte limits enforced before ExcelJS parsing. |
| `scripts/lib/portfolioContentGeneration.ts` | Workbook URL and payload checks, XLSX parsing, worksheet and row validation, formula extraction, hashing, and metadata finalization. |
| `scripts/lib/pngMetadata.mjs` and `scripts/stripPngMetadata.mjs` | Strict, resource-bounded PNG chunk parsing and lossless removal of non-rendering text, EXIF, and provenance chunks from contributed research media. |

Deployment replaces the development snapshot with one strict workbook-derived candidate, tests it, and builds the exact static artifact without fetching again. It does not commit the deployed production or stable preview candidate. See [Content pipeline](../content/CONTENT_PIPELINE.md).

The local `resume.csv` compatibility template must remain header-only. It is never a remote workbook tab or a source of published resume content; a workbook containing a `resume` worksheet is invalid.

## Styling architecture

`src/app/layout.tsx` imports focused style sheets directly in their intended cascade order.

| File | Scope |
| --- | --- |
| `tokens.css` | Typography, spacing, radii, timing, semantic colors, solid surface tiers, theme values, borders, and restrained shadows. |
| `base.css` | Document defaults, body, typography, links, and focus foundations. |
| `layout.css` | Shell, containers, page introductions, header, and footer layout. |
| `glass.css` | Solid surface primitives, cards, buttons, links, chips, dividers, and blobs. |
| `navigation.css` | Desktop and mobile navigation, theme disclosure, profile preview, and route indicator. |
| `src/features/home/portfolio.css` | Home composition, profile, highlights, and native education presentation. |
| Feature `*.css` files | Experience, Projects, Research, Recommendations, Skills, Legal, Contact, and Resume presentation. |
| `content.css` | Neutral cards, featured grids, content typography, and empty states. |
| `src/features/research/research.css` | Research modules, evidence rows, graphical-abstract containment, video presentation, and preview-dialog presentation. |
| `motion.css` | CSS-only page entrance plus scroll reveal and compression states. |
| `skeletons.css` | Static solid loading placeholders and transparent canonical header ink whose line fragments follow resolved typography. |
| `interactions.css` | Shared Hover Base states and reduced-motion behavior. |
| `utilities.css` | Small reusable utility classes. |

The principal responsive thresholds are 980, 860, 720, 620, 520, 480, and 380 CSS pixels. Use the existing breakpoint that matches the affected layout instead of adding a near-duplicate threshold.

## Cloudflare runtime boundary

`functions/api/contact/verify.ts` verifies a Turnstile response and issues a short-lived signed verification ticket. `functions/api/contact.ts` validates that ticket and the contact payload, checks mail-domain routing, reserves a pseudonymous D1 quota slot, and sends two sequential idempotent Resend requests. The handlers import `functions/_shared/contact.ts`, an export-only facade. Its focused modules keep public contracts, request construction, configuration policy, payload parsing, Turnstile, DNS, D1, ticket, transport, and delivery code independently reviewable; the minimal reservation schema lives under `migrations/`.

`public/_routes.json` is the deployment allowlist for those exact Function paths. Broadening it changes the runtime and security boundary and requires tests plus updates to [Contact system](../security/CONTACT_SYSTEM.md) and [Security](../security/SECURITY.md).

## Tests

Tests stay next to the behavior they protect when practical:

- component and route tests under `src/`;
- Function tests under `functions/`;
- content-generation and automation tests under `scripts/`;
- CSS contract tests next to the component or style behavior they protect.

Vitest discovers the complete suite. ESLint, TypeScript, the static build, documentation validation, artifact checks, and deployment smoke tests provide additional layers. See [Testing](../quality/TESTING.md).

## Where should this change go?

| Change | Primary locations | Also review |
| --- | --- | --- |
| Add or change a portfolio content field | template header, `types.ts`, normalization, validation, selector, component | Content tests, schema, mapping, public workbook, security impact |
| Change an existing sheet column | matching template and content helpers | Remote workbook header, schema, tests, hash behavior |
| Add a Home section | `HomeOverview.tsx` and a focused portfolio component | Home selector, skeleton, responsive CSS, accessibility, tests, mapping |
| Add a detail route | `src/app/<route>/` and `src/lib/routing/siteRoutes.ts` | Navigation, metadata, loading state, tests, smoke coverage |
| Change a theme token | `src/styles/tokens.css` | All themes, focus states, contrast, design system, theme tests |
| Add a surface primitive | `src/components/glass/` and `glass.css` | Hover Base state, semantics, reduced motion, solid-tier design system |
| Change navigation or footer behavior | layout and navigation components plus CSS | Keyboard behavior, route tests, footer regressions, accessibility |
| Change contact behavior | contact components, Functions, migrations, and contact tests | Privacy and security pages, Function routes, D1 retention, WAF review, contact docs |
| Add a runtime endpoint | `functions/` and `public/_routes.json` | Threat model, limits, rate limiting, headers, tests, operations |
| Change artifact behavior | deployment scripts under `scripts/` | Workflow, package-script tests, deployment and operations docs |
| Change deployment behavior | workflow, deployment scripts, and `wrangler.jsonc` | Permissions, exact-SHA guard, preview isolation, tests, docs |
| Add or reorganize documentation | owning guide and `docs/README.md` | Relative links, `npm run docs:check`, root README discoverability |

## Related guides

- [Architecture](ARCHITECTURE.md)
- [Content pipeline](../content/CONTENT_PIPELINE.md)
- [Design system](../design/DESIGN_SYSTEM.md)
- [Testing](../quality/TESTING.md)
- [Maintenance](../development/MAINTENANCE.md)

Each route segment layout composes `RouteNoScriptFallback` outside its sibling loading boundary. Its native fallback exposes the complete server page only when scripting is disabled, while normal route children retain their direct `site-main` relationship for motion and skeleton checks. Research supplies its feature fallback through `ResearchNoScriptRouteGate`; shared layout components do not import feature modules. No runtime content fetching or export rewriting is involved.
