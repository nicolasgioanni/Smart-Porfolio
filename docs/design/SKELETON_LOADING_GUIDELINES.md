# Skeleton loading guidelines

Skeletons are route-transition loading states. They reserve familiar geometry while Next.js resolves a statically generated route; they do not hide runtime content fetching.

## Static-first rule

Render generated static content whenever it is available. Do not fetch portfolio content in a client component to justify a skeleton.

The generated `enable_skeletons` setting controls whether route loading files return their skeleton component. No route adds an artificial delay.

## Components

Reusable primitives and compositions include:

- `SkeletonBlock`
- `SkeletonText`
- `SkeletonButton`
- `RouteHeaderSkeleton`
- `RouteSkeleton`
- `PageSkeleton`
- `HomePageSkeleton`
- `ResearchPageSkeleton`
- `ProjectsPageSkeleton`
- `ExperiencePageSkeleton`
- `RecommendationsPageSkeleton`
- `ResumePageSkeleton`
- `ContactPageSkeleton`
- `LegalPageSkeleton`

## Route behavior

| Route group | Loading composition |
| --- | --- |
| Home | Profile shell, core content sections, three skills cards, and recommendation footprint. |
| Research | Page introduction, compact audience selector, one abstract/divider/video module for CytoCV, and two vertically centered abstract-only modules for AML and Guide Donor Scheduler. |
| Projects | Canonical page introduction and content-derived gallery cards with title, optional status badge, sentence, media, one switcher-control footprint, and source/demo/download action footprints. |
| Experience | Page introduction, compact audience selector, and six logo-led template role cards, including two identity-only cards and four with evidence-row footprints. |
| Recommendations | Page introduction and five recommendation-card footprints. |
| Resume | Page introduction and private-resume request panel. |
| Contact | Page introduction and form-shell footprint while the static contact route resolves. |
| Contact Terms, Terms, Privacy, Security | Canonical legal header and route-specific section footprints. |

Each route `loading.tsx` calls `shouldRenderSkeletons()` before returning the page-specific composition. The setting changes loading polish, not route content.

## Layout matching

- Use the same grids, radii, spacing tokens, and approximate block heights as the destination.
- Reserve body image, paragraph, metadata, and action geometry without inventing or imitating prose. Canonical page-header ink is the intentional exception described below.
- Update a skeleton when its route changes enough to create a noticeable layout jump.
- Keep the Home Current Work and Experience footprints aligned with their date-range/duration first line and separate location line; the current template uses four organization groups across six roles.
- Keep responsive column changes aligned with the destination style sheet.
- For the Home hero, preserve the established desktop and phone geometries. At `721–980px`, mirror the resolved greeting → compact profile/contact row → details order, its two-column `minmax(160px, 0.8fr)` / `minmax(280px, 1.2fr)` profile geometry, `var(--space-6)` rhythm, and `clamp(150px, 20vw, 184px)` portrait. Do not add viewport-specific markup or change the visual viewport matrix solely for this intermediate geometry.

## Canonical header geometry

`src/lib/content/routeHeaderContent.ts` is an exhaustive registry for every registered route. Resolved pages and `RouteHeaderSkeleton` reuse its eyebrow, title, description, placement, and accessory contract. The Home entry is intentionally `null` because Home has a different hero composition.

`RouteHeaderSkeleton` renders the exact canonical strings inside an `aria-hidden` header. The text color is transparent while each browser-generated line fragment receives one flat `--color-skeleton-surface` fill through `box-decoration-break: clone`. Pointer selection and interaction are disabled. This lets the browser derive the real typography, wrapping, and line boxes at every width without viewport JavaScript, fake prose, or per-route width tables.

Experience is the only generated page-header override. Both its resolved route and loader pass validated `getPortfolioContent()` data through `resolveRouteHeaderContent()` so they share the generated `profile.experienceSummary` or the registry fallback exactly. Do not add another generated override outside that resolver.

Research card footprint counts come from validated selected detail items and the same `getResearchVisibleResources()` resolver used by resolved cards. Only the isolated visual renderer may inject controlled canonical local-template Research items; normal loading boundaries and direct alignment remain generated-workbook driven.

Projects card counts and action footprints come from the selected validated records and the same source-first action resolver as the resolved page. Home takes its compact project footprints from the selected Home records. Both the older three-row workbook and migrated five-row workbook remain supported. The gallery loader mirrors the two-column `981px` boundary, single-column `980px` boundary, and reserved media ratios without interactive tabs or copied body text. Controlled local-template Projects and Home items are injected only for the isolated visual snapshots; normal loaders and direct alignment use generated content. The Projects loader mirrors the resolved card’s three desktop rows: a normal-flow title, badge and summary header with inline attribution where present; top-aligned media with a centered padded 44px control; and an inset divider with source-first actions. Preserve the `16:10` desktop and `4:3` narrow media footprint.

Research preserves two resolved media footprints. CytoCV uses graphical abstract first, one divider, then video; above `920px`, the two static rows use equal flexible centered tracks, and at `920px` and below they return to natural heights. The one-pixel divider is inset `24px` on desktop and `16px` on narrow layouts. AML and Guide Donor Scheduler each use one full-height abstract wrapper that centers the complete title-and-frame group above `920px`, remains capped at `32rem` with `16px` padding, and returns to intrinsic natural height at or below the breakpoint. Graphical-abstract frames retain their 16:9 containment geometry. No scene, legend, label, caption, animation, or playback-control placeholder represents removed UI. Keep every placeholder noninteractive while updating these frames.

## Accessibility

Primitive blocks use `aria-hidden="true"`. `PageSkeleton` exposes a labelled region with `aria-busy="true"`. The canonical header strings exist only inside an `aria-hidden` ancestor and are transparent, non-selectable, and noninteractive, so they do not become headings, copy, focus targets, or announcements in the accessibility tree. Body skeletons contain no fake text, links, buttons, or form controls.

The page-level busy region is sufficient. Do not add a live region for every placeholder.

## Reduced motion

Skeletons use static solid `--color-skeleton-surface` fills in every motion setting. Placeholder geometry remains visible so the loading state still reserves space; do not add shimmer, gradients, blur, or glow.

## Visual and transition regression coverage

`tests/e2e/standaloneSkeletonDocument.ts` provides the shared same-origin inert document and asset-readiness contract for the alignment and visual suites. It carries only the real shell's resolved HTML/body attributes, generated body font class, and absolute compiled stylesheet hrefs. Fixtures contain canonical server-rendered `RouteSkeleton` markup, no application scripts, and no `nextjs-portal`, so neither React reconciliation nor the Next development toolbar can affect measurements or pixels.

`tests/e2e/skeleton-alignment.spec.ts` compares resolved page-header Range line boxes with canonical loader ink relative to the persistent `site-main` shell. It covers compact, phone, tablet, transition, and fluid desktop widths; representative wrap boundaries; the generated Experience summary; Home overflow; Projects and Research detail footprints; Light and Dark; and reduced motion. Research footprint checks distinguish the CytoCV two-row video stack from single centered abstracts, comparing row order, divider insets, the `32rem` cap, `16px` padding, desktop centering, and narrow intrinsic height. The CytoCV rendering keeps equal desktop rows internally; loader prose remains nonsemantic placeholder geometry rather than an exact copy of resolved captions. Run it locally with `npm run test:e2e:skeletons:alignment`. Keep its existing header font-metric tolerance strict.

`tests/e2e/skeletons.visual.spec.ts` additionally asserts dark-theme resolution, stylesheet count and load state, `document.fonts.ready`, the loaded Space Grotesk face and computed font, static skeleton block styling, and stylesheet/font request or HTTP failures while the two-frame layout settle is in progress. Browser warnings, errors, and page errors are rejected before and after each screenshot. The source document's inline development style only defines Next toolbar fonts and is intentionally not copied. It covers every registered route at desktop and mobile widths plus the selected `980px` boundaries. Baselines are Linux-only, live under `tests/e2e/__screenshots__/linux/`, and are captured manually on Ubuntu 24.04 through the read-only baseline workflow. Review every PNG update deliberately.

Research visual snapshots inject controlled canonical local-template detail items only through the isolated renderer for deterministic baselines. Normal Research loading boundaries and component or alignment coverage remain generated-workbook driven.

The CytoCV video loader preserves its reviewed three static 44px blocks inside the media frame. AML and Guide Donor Scheduler reserve only the titled graphical-abstract footprint. Every loader remains an `aria-hidden` placeholder without links, buttons, tooltips, or playback behavior; the video blocks do not map to the enhanced player’s action count. Alignment checks compare both media shapes. Intentional geometry changes require newly reviewed Linux Research baselines while the viewport matrix and total image count remain unchanged.

`tests/e2e/skeletons.transition.spec.ts` disables viewport prefetch before hydration, clicks real rendered Next links, and holds a target non-prefetch RSC request for every non-Home route. A route with no source link or no held navigation request fails; it must never pass by skipping. With these synchronous Server Component routes, holding the whole Flight response keeps the source body in place rather than mounting a streamable `loading.tsx` fallback. This validates App Router request and navigation ownership in development. The published site is a static export, where Next 16 does not support loading UI streaming, so canonical static markup, busy semantics, and no-animation contracts remain the deployed-artifact geometry protection.

The portable `npm run test:e2e:priority` command runs direct alignment and held-navigation transition coverage. Full CI derives browser assignments from one complete discovery set: two Ubuntu Chromium functional shards carry assigned functional skeleton cases, while a separate Ubuntu visual selection runs the Linux zero-difference matrix; narrow Firefox/WebKit selections retain their assigned critical coverage. `npm run test:e2e:skeletons` remains the local aggregate command for direct alignment, held-navigation transition, and Linux visual specifications. Local Windows priority runs must not compare Linux baselines. See [CI input and evidence contracts](../quality/CI_CONTRACTS.md) for the authoritative workflow graph.

## Baseline maintenance

Use the [repository skeleton regression skill](../../.agents/skills/portfolio-skeleton-regression/SKILL.md) before changing skeleton geometry, route coverage, or the browser workflow. Capture baseline candidates only through the manual Ubuntu 24.04 workflow for the exact selected revision, review every artifact image, then commit the approved Linux bytes. Do not create Windows or macOS snapshots, relax the zero-difference comparison, or mutate hydrated application DOM to construct a fixture. If the route or viewport matrix changes intentionally, update the visual specification, the baseline workflow count guard, its tests, and the reviewed images together.

## Use skeletons for

- App Router route transitions;
- a real Suspense boundary with deferred UI;
- image placeholders when final geometry is known;
- future optional refresh behavior that does not replace initial static delivery.

## Do not use skeletons for

- static content already present in route output;
- hiding a slow browser request for portfolio data;
- replacing error or honest empty states;
- simulating interactive controls;
- forcing a loading animation to appear for a minimum time.

See [Design system](DESIGN_SYSTEM.md), [Accessibility](ACCESSIBILITY.md), and [Performance budget](../quality/PERFORMANCE_BUDGET.md).
