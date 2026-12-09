# Design system

Smart Portfolio uses a restrained, solid-surface visual language to organize evidence without reducing readability. Semantic tokens, focused CSS files, and reusable React primitives keep Light, My mode, and Dark behavior aligned while allowing each mode to have its own visual character.

## Design goals

- Keep professional evidence more prominent than decorative effects.
- Use semantic surface tiers, fine borders, and restrained neutral elevation to define hierarchy.
- Preserve readable static content when JavaScript or motion is unavailable.
- Do not use CSS gradients, glow, decorative overlays, backdrop blur, or mask fades for interface hierarchy. Research video controls have a narrowly scoped translucency/backdrop-blur exception described below.
- Provide consistent keyboard focus, selected state, disabled state, and reduced-motion behavior.
- Keep Home concise while making deeper context available on focused routes and in accessible dialogs.

## Sources

| Concern | Primary source |
| --- | --- |
| Semantic tokens and themes | `src/styles/tokens.css` |
| Document and type defaults | `src/styles/base.css` |
| Shell, pages, header, and footer | `src/styles/layout.css` |
| Glass primitives and controls | `src/styles/glass.css` and `src/components/glass/` |
| Modal lifecycle and motion | `src/styles/dialog.css` and `src/components/overlay/ModalDialog.tsx` |
| Navigation and theme disclosure | `src/styles/navigation.css` and navigation components |
| Portfolio pages and cards | `src/styles/content.css`, `src/styles/detail.css`, feature-owned styles under `src/features/`, and neutral shared components |
| Interaction states | `src/styles/interactions.css` |
| Motion | `src/styles/motion.css` and motion components |
| Loading states | `src/styles/skeletons.css` and loading components |
| Contact experience | `src/features/contact/contact.css` and contact components |

`src/app/layout.tsx` imports these files in cascade order. Do not introduce a second global entry point that changes their order implicitly.

## Themes

The supported palette identifiers are `navy`, `light`, and `dark`. System is an automatic preference, not a fourth palette.

| Identifier | Menu label | Role |
| --- | --- | --- |
| `light` | Light | Warm editorial light mode: ivory canvas, parchment panels, mist-blue cards, and deep navy structure. |
| `navy` | My mode | Signature mode: layered midnight navy with cream accents, quiet secondary neutrals, and muted blue-gray surface tiers. |
| `dark` | Dark | Layered graphite mode: neutral charcoal surfaces with restrained electric blue and violet interaction color. |

The `navy` identifier intentionally remains stable for generated content, `data-theme`, and existing browser preferences, while its visitor-facing name is My mode. The generated `default_theme` setting selects the server-rendered fallback. Before body paint, `ThemePreferenceScript` gives a valid stored override precedence and otherwise maps the device preference to Light or Dark. `ThemeSwitcher` presents System before the three palettes as a labelled button group. `useThemePreference` follows live system changes until a manual palette is selected, stores only manual overrides, synchronizes cross-tab changes, and removes the override when System is selected.

`src/lib/theme/themeTransition.ts` is the single hydrated write boundary. It progressively uses the browser View Transitions API for a `160ms` opacity-only root snapshot fade after interaction or a live preference update. It never delays or animates the prepaint script or first hydration reconciliation, and it falls back to the same immediate token swap when motion is reduced, the document is hidden, the palette is unchanged, or the API is unavailable or fails. Components continue to consume semantic palette tokens rather than declaring their own theme transition rules.

Viewport or document-state changes may abort a native transition. The shared helper handles rejections from `ready`, `updateCallbackDone`, and `finished` without undoing the palette write; the chooser still receives the original `finished` promise for its own interaction lifecycle.

Components must use semantic variables such as `--color-ink`, `--color-muted`, `--color-line`, and `--color-surface`. Do not read a palette-specific variable from a component rule when a semantic token expresses the role.

My mode keeps its midnight-navy canvas and solid surface hierarchy. Its principal cream accent is `#F4F1EA`, with `#FCFAF5` for strong text and `#CECDC7` for secondary text. Buttons, brand marks, links, focus rings, borders, and surface tints use those cream values through semantic tokens; alpha values remain role-specific.

## Semantic tokens

`tokens.css` defines five main token groups:

- typography, line height, and font weight;
- spacing, container widths, and header offsets;
- radii and solid surface tiers;
- transition timing and easing;
- semantic color, surface, border, shadow, and interaction values per theme.

Aliases such as `--color-canvas`, `--color-ink`, `--color-surface`, and `--color-line` let layout and component styles remain theme-independent. Role-specific tokens distinguish card layers, header and menu surfaces, page accents, fields, focus rings, status colors, and solid interaction states without component-level theme selectors. Light must retain distinct off-white, light-gray, and blue-gray tiers; Dark must retain distinct charcoal and slate tiers. New theme values must define the complete semantic set rather than depending on another theme's cascade accidentally.

## Typography

Space Grotesk is loaded through `next/font` with Segoe UI and sans-serif fallbacks. The 16px root remains the conversion basis, while user-facing text follows a compact semantic ladder derived from the CytoCV interface.

| Use | Token | Size |
| --- | --- | --- |
| Eyebrow and step labels | `--font-size-eyebrow` | `0.6875rem` (11px) |
| Captions, validation errors, and utility footer text | `--font-size-caption` | `0.75rem` (12px) |
| Supporting metadata | `--font-size-small` | `0.8125rem` (13px) |
| Primary copy, navigation, and form controls | `--font-size-body` | `0.875rem` (14px) |
| Prominent copy and quotation emphasis | `--font-size-body-large`, `--font-size-quote` | `0.9375rem` (15px) |
| Control glyphs | `--font-size-control-glyph` | `1rem` (16px) |
| Feature leads | `--font-size-lead` | `1.0625rem` (17px) |
| Diagram symbols | `--font-size-diagram-symbol` | `1.125rem` (18px) |
| Card headings | `--font-size-card-title` | `1.25rem` (20px) |
| Section headings | `--font-size-section-title` | `1.375rem` (22px) |
| Research project titles | `--font-size-research-title` | Fluid 25.6-36px |
| Resume and compact flow titles | `--font-size-resume-title` | `1.625rem` (26px) |
| Route and form titles | `--font-size-page-title` | 24-26px, responsive |
| Home greeting | `--font-size-hero-title` | Fluid 30-44px |

Use four supported font weights: `--font-weight-regular` at 400, `--font-weight-medium` at 500, `--font-weight-semibold` and `--font-weight-bold` at 600, and `--font-weight-heavy` at 700. Do not introduce fractional intermediate weights.

Body copy uses normal or relaxed line height. Keep paragraph width and spacing readable instead of shrinking type to fit a card. Heading levels express document structure; visual size comes from classes and tokens. Decorative or icon-sized text must not replace a semantic text token for readable content.

## Spacing and radii

The spacing scale runs from `--space-1` at 0.25rem through `--space-16` at 4rem. Prefer these values for gaps, padding, and section rhythm.

Radii express component role:

- `--radius-card` for content cards and inline interaction surfaces;
- `--radius-panel` for section-level surfaces and dialogs;
- `--radius-dock` for header and footer islands;
- `--radius-pill` for chips and pill controls.

Do not create a unique radius or near-duplicate spacing value for one component without a layout reason.

## Layout

`--container-width` is 1180px. The desktop header has separate full and compact widths, while `--header-offset` and `--scroll-margin-top` keep sticky navigation from covering anchored content. Mobile uses `--mobile-dock-clearance` plus safe-area insets to reserve room below route content and anchored targets.

`PageContainer`, `PageIntro`, `SectionHeader`, and `FeaturedGrid` own common route geometry. Home uses full-width top-level rows inside `home-overview-grid`; detail routes use evidence-specific lists and showcases.

The implemented Home order is:

1. Profile overview
2. Experience
3. Education
4. Research
5. Projects
6. Skills
7. Recommendations when enabled
8. Global footer

Do not reorder these sections through CSS. Change `HomeOverview.tsx`, skeleton composition, tests, content mapping, and documentation together.

## Surface primitives

| Primitive | Use |
| --- | --- |
| `GlassSurface` | Page introductions, Home sections, profile shell, dialogs, and large panels. |
| `GlassCard` | Reusable card surface and the base for `PortfolioCard`. |
| `GlassBlob` | Floating header and progressive footer docks. |
| `GlassButton` | Primary and secondary commands or route calls to action. |
| `GlassLink` | Section-level text links. |
| `GlassIconButton` | Labelled icon-only controls. |
| `GlassIconLink` | Social and external destinations. |
| `GlassChip` | Short metadata, skills, roles, and facts. |

The existing `Glass*` component names are compatibility names for solid surface primitives. They use one-pixel borders, semantic opaque backgrounds, and restrained neutral shadows. `enable_glass_effects` remains a generated-setting compatibility switch; both paths preserve the same opaque hierarchy without backdrop blur.

Keep nested Home cards quieter than their outer section. A nested card should not compete with the panel through stronger decoration or shadow.

## Header and navigation

Above `980px`, the header is a sticky `GlassBlob` that server-renders expanded. Client behavior compacts it after downward scroll beyond the threshold, restores it on upward scroll or pointer proximity, and keeps it expanded while keyboard focus or the theme disclosure requires stable controls.

Desktop navigation uses a persistent animated route indicator plus `aria-current="page"`. At `980px` and below, the surface island becomes a fixed bottom dock. The profile mark and name are hidden, while one viewport-bounded native swipeable rail presents the route list followed by the configured GitHub, LinkedIn, Email, and theme controls. The rail, rather than the full route list, owns horizontal overflow; it uses scroll snapping, padded ends, hidden scrollbars, and native hard clipping so every route and action remains reachable without widening the dock or document.

The desktop profile mark opens an image preview only when an image exists. The theme disclosure opens below the desktop trigger and above the mobile dock trigger. The shell reserves safe-area-aware bottom clearance so neither route content nor anchored targets end beneath the dock. Header motion uses centralized duration and easing tokens.

## Profile overview

The Home profile shell is the only hero-scale surface. It includes:

- portrait and identity details;
- one H1 greeting using the preferred name fallback;
- a static or configured rotating role;
- short About copy;
- full-width current work;
- a two-column Education and Research row.

Current work, education, and research are generated from explicit content references with deterministic fallback selection. Organization and institution logos render beside text without an additional decorative frame. A missing mark leaves a text layout rather than inventing a logo.

The SIO employer mark has explicit light and dark SVG views so Home and Experience can match the selected palette even when an embedded SVG does not inherit it from the page. The original image retains its authored URL and accessible text; a contained, transparent presentation layer selects the view without JavaScript.

The compact Research panel uses structured byline and lab fields when present. In legacy summary mode it uses the documented summary fallback. Verified resources are links; unavailable resources remain clearly disabled and non-interactive.

## Portfolio cards

Use `PortfolioCard` variants according to meaning:

| Variant | Purpose |
| --- | --- |
| `summary` | Standard overview card. |
| `detail` | Complete evidence card. |
| `compact` | Dense groups such as skills. |
| `cta` | Focused action panel. |
| `media` | Card with primary media. |
| `timeline` | Experience timeline entry. |

Research and project Home cards use concise copy and bottom-aligned verified actions. At `720px` and below, they show one short sentence from `homeMobileSummaries.ts`; unknown IDs use the first authored summary sentence. The `721–860px` intermediate Home layout uses that same concise summary and hides Home Project skill chips to keep half-width windows readable; full copy and skills return at `861px`. CSS selects the server-rendered copy for the viewport. Research Home cards omit dates and locations at every size. Project Home skill chips appear above `860px` only. Phone Home sections use 16px panel padding, slightly tighter gaps, 17px card headings, and 13px supporting copy. The Projects route uses the visual gallery below, while the Research route uses its alternating project showcase.

Home section route actions use compact buttons aligned with the section heading. They remain visually subordinate to primary page actions.

### Home Education details

The Home Education history keeps the institution, program, concentration, dates, and optional location visible. Each entry's authored bullets start collapsed behind a compact `Show more` disclosure below its metadata; the control becomes `Show less` when expanded. The control stays above the bullets, and the section grows in normal document flow at every viewport width. Entries expand independently and entries without bullets omit the control.

Use the shared compact Hover Base 1 treatment and semantic palette tokens. Preserve the existing bullet typography and spacing, keep the control content-width, and provide a comfortable touch target. The native disclosure remains usable without JavaScript; client enhancement adds the bounded height and opacity transition described in [Animation guidelines](ANIMATION_GUIDELINES.md#home-education-disclosure).

### Projects gallery

The Projects route uses two equal columns above `980px` and one column at or below that boundary. Each `PortfolioCard` keeps its title, concise workbook summary, status badge, and source-first actions visible around a preview frame. Five known IDs use three real homepage screenshots, the supplied Clair desktop screenshot, or the native LeetNotes sheet-to-files preview alongside a code-rendered Architecture diagram. The selected view belongs to the individual card; there is no carousel, autoplay, or shared selection.

The shared media footprint is `16:10`, changing to `4:3` on narrow screens. Captured website previews fill their matched frames without distortion; Clair remains contained and uncropped. The whole rounded media frame is the fine-pointer hover target: it lifts `3px` over `280ms` and receives a restrained `2px` `--color-media-interaction` outline, with a matching keyboard-visible focus treatment. The semantic token is light blue in dark palettes and dark blue in the light palette. One centered 44px button under the frame switches preview and workflow. Its overlapping labels crossfade over `180ms`, while the longest label plus generous horizontal padding sets a stable intrinsic width. A perspective scene rotates its two always-mounted faces from `0deg` to `-180deg` on the vertical axis over `520ms cubic-bezier(.65, 0, .35, 1)` and reverses from the current transform. Each face owns its clipping and reverse-side hiding, so the rotor remains unflattened. Reduced motion applies the state immediately and removes the hover lift. Desktop paired cards use shared header, visual/control, and footer rows; each visual begins at the row top and source-first actions remain in the footer. The title and status badge share a normal two-column header row, while NotePal’s co-development credit follows its summary as a second sentence. Parth Gupta’s name links to LinkedIn with an external-link icon, a hover/focus underline, and an accent color. A thin inset semantic line separates the media/control region from the source-first footer actions. Diagrams use real HTML labels over native SVG geometry, and unknown project IDs retain authored copy and image without fabricated workflows. See [Project showcase content and artwork](../content/PROJECT_SHOWCASE.md) for the registry, attribution, and workbook handoff.

### Research showcase

The dedicated Research route opens with the focused title `Applied AI Research` and a short summary that foregrounds CytoCV and adversarial machine learning. Its projects remain in content-defined order and render as full-width research modules. CytoCV has two media rows in reading order: graphical abstract first, then video. AML and Guide Donor Scheduler show only their titled, expandable graphical abstract. The content column alternates left and right on desktop while each media shape retains its own order.

At widths above `920px`, CytoCV's two rows share the available visual-column height, are centered in their own flexible tracks, and hold media no wider than `32rem` with `16px` local padding. Its one-pixel divider stays inset by `24px` from the column edges. AML and Guide Donor Scheduler use a full-height single-media wrapper that vertically centers the complete title-and-preview group at the same cap and padding. At `920px` and below, the visual column precedes the content in natural flow; every wrapper follows its intrinsic media height and the CytoCV divider inset becomes `16px`. The project visual column has one opaque full-column background. Only exterior card corners clip; graphical-abstract and video-player frames keep their own intended radii.

Within that centered media group, each abstract keeps a local rounded frame and remains uncropped with `object-fit: contain`. Resolver-owned media labels appear as compact text immediately above the player or abstract preview; they identify the media and do not replace the project heading. The video duration remains secondary to its label. Its native preview button receives a restrained direct lift on fine-pointer hover and keyboard focus without adding decorative glow or elevating the entire card. Activation opens the shared fitted Research media dialog: media is capped near 1120px wide, the complete frame stays within 84dvh, and safe-area-aware outside gutters remain at least 16px on phones and 32px on desktop. The solid frame preserves the full image in both axes, keeps modest internal padding, and provides a permanently visible 44px close control. Unknown projects without a valid abstract use a neutral labelled research diagram rather than an invented project mark.

CytoCV's self-hosted supplementary video keeps its resolver-owned title and duration above one shared player used inline and in the enlarged dialog. Native controls remain in the server output and without JavaScript. Enhanced playback centers its play/pause button at 50% in both axes and pairs it with a compact inset bottom bar: both reveal on pointer activity, fade after four seconds without pointer movement, and hide when the pointer leaves, including while paused. Keyboard-visible focus, scrubbing, open settings or volume controls, media feedback, and touch reveal keep them available. There is no duplicated top bar. The bottom bar places play and sound at the left, and captions, settings, and fullscreen at the right, while retaining 44px transport targets around smaller visible discs and centered SVGs. Inline playback uses the available width; enlarged and fullscreen playback center the bar at roughly one third of the player while enforcing a usable control-width floor and viewport gutters. The seek row has its own modest top inset so the track and time do not touch the bar edge.

The sound button toggles mute directly. Hover, keyboard focus, or touch activation expands a `100px` horizontal wrapper containing a `96px` native volume slider beside it and collapses that slider after the sound region is left, without a separate mute action. Settings use a compact root menu whose exact `Playback speed: 1x` row opens a stable-width speed view with a native horizontal range. Its `0`–`5` positions map to `0.5x`, `0.75x`, `1x`, `1.25x`, `1.5x`, and `2x`; the selected rate is centered above and `0.5x`/`2x` labels sit below. The rate updates live while settings stay open. An icon-only Back control with the accessible name `Back to video settings` restores the speed-row focus. The outer popover opens and closes vertically over 180 milliseconds while its root and speed views overlap in a clipped grid viewport and crossfade with six-pixel horizontal movement. The active view determines the natural panel height; the outer shell permits only genuine active-view vertical overflow, and neither dimension animates. Inactive views become inert and aria-hidden immediately. The enhanced media frame clips without becoming a focus-scrollable container; genuine settings overflow stays in the menu’s vertical scrollport. Supported picture-in-picture and the inline enlarged-view action remain secondary root actions. Fine-pointer menu rows stay compact while coarse-pointer rows retain 44px targets. Captions remain available, while the reviewed transcript artifact is intentionally not linked by the interface.

Only the Research video control layer uses liquid glass: its buttons, sliders, settings, and captions use approximately 30% opaque deep-navy surfaces with restrained backdrop blur, fine borders, and rounded controls. The bottom bar itself stays a transparent layout shell with no background, border, radius, shadow, or blur in the normal, glass-disabled, reduced-transparency, and forced-color paths. Component-scoped light ink, local shadow, and translucent borders keep labels and icons readable over every video frame; semantic theme accents remain for progress and selected states. Unsupported blur, reduced transparency, and forced-color modes receive opaque readable controls. Research cards, media dialog frames, and skeletons remain solid. The inline volume slider expands and collapses through width and opacity, while reduced motion applies both states immediately. Every transport and the center control has a restrained semantic hover/focus state without moving the centered control. Inline non-fullscreen playback and mobile enlarged/fullscreen playback use two aria-hidden caption layers to hand a cue off over 200 milliseconds: the lower layer exits down as controls appear and the raised layer enters from above, then reverse when controls hide. Toggling captions retains the outgoing cue for a 180-millisecond fade, cancels that exit when captions return rapidly, and hands off immediately in native or picture-in-picture presentation. Both mobile caption layers use the same responsive typography and wrapping. Mobile enlarged/fullscreen captions are positioned against the contained picture and measured control bounds, with a lower idle position and the nearest clear raised position; upper placement is reserved for collisions. A compact cue can temporarily hide the redundant center play/pause control when their bounds intersect or compact settings are open; bottom-bar playback controls remain available, with a keyboard entry on the named player and protection for existing center-control focus. Native captions remain available for fallback and native presentation modes. Fullscreen uses the browser container API where possible and a safe-area-aware, full-viewport shared dialog otherwise. This fallback preserves the video element and may leave browser chrome visible; the fitted enlarged popup retains its 84dvh frame limit. All player text uses the primary sans-serif family at regular weight; the resolver-owned title and duration stay outside that console treatment.

The shared `Overview` and `Technical` selector changes all research narratives at once. Each collapsed evidence row carries a complete lead; expansion adds supporting bullets and tools. One evidence row across the whole route may be selected at a time. Research cards pair a subtle content-order label with the authored organization mark, omit redundant timeline metadata, and retain 44 CSS-pixel resource targets. Above `980px`, every summary row stays in document flow and only its selected evidence panel layers below it; the panel never reserves or reflows later rows. The visual column keeps local clipping and the outer-side card corners, so media remains contained while the content column can let an evidence panel layer over following cards. At `980px` and below, the same panel returns to normal flow. Verified resources stay interactive, while the CytoCV `Manuscript` placeholder is a native disabled button with its exact visible label.

### Experience showcase

The dedicated Experience route combines its heading, spreadsheet-backed summary, and page-wide detail control in one strong introduction panel. The same compact `Overview` and `Technical` selector used by Research is inset at the panel's top-right edge on desktop, while the heading and summary retain the remaining width. The selector swaps the narrative depth for every logo-led role card while identity metadata remains stable. Role cards keep date range and inclusive duration together on their first metadata line, then location directly below; current durations progressively enhance from the browser-local month after hydration and refresh whenever the page becomes visible again, while server output retains the date range. Cards omit role badges; when a mode has no summary, sections, or resources, the card ends after its identity without a placeholder or empty body.

The segmented selector uses one translated solid lens, measures 12.25rem, and keeps each mode button at least 44 by 44 CSS pixels for every pointer capability. Below `760px`, the selector returns to document flow beneath the summary without expanding to the panel width. On small screens, evidence returns to the full card width and result signals move below their disclosure summaries. Each collapsed evidence row communicates its central fact; expansion adds context and tools tied to that row, and one row across the route may be selected.

Experience and Research cards use a restrained neutral shadow and two-pixel lift only during genuine fine-pointer hover. Their selected detail panel is opaque, and its inner body caps and scrolls only content longer than `60dvh` on desktop while shorter content keeps its intrinsic height. The selected summary and panel share the card's semantic opaque surface, with square joined corners and no seam, panel shadow, or independent hover fill. A noninteractive top-and-side outline crossfades with the displaced list separator and fully fades within `320ms`; its visual state and stacking remain through the `520ms` panel-height transition. It does not use persistent trigger inset shadows. The panel closes before a changed audience level or responsive mode can carry it across layouts. When a disclosure retains focus, the card keeps its resting geometry and shadow while the focused control supplies the keyboard-visible ring; `:focus-within` may strengthen only the card border. This prevents persistent card-wide elevation from reading as an extra layer after scrolling.

## Skills

Home groups selected skills by `category` and `category_order`. The published content currently produces three cards with four skills each. At `720px` and below, each compact group places its skills in one flexible row with 12px labels, abbreviated TS / JS, TF / Keras, and LLM / RAG names, no icons, and 44px-high targets. Full skill names and dialog content remain available through the accessible trigger and dialog. A skill with the complete proficiency, summary, and evidence set renders as a button that opens the shared dialog. Incomplete legacy detail sets render as static badges.

The shared portal-backed dialog is modal, traps focus, closes through Escape, backdrop, or button, restores trigger focus, and removes background scrolling. Profile previews and project cards reuse the same interaction contract. Each consumer owns only its content, accessible label, initial-focus target, and visual geometry.

## Recommendations

Recommendation cards render the full quote with an optional validated inline link. Above `720px`, they expose `Show more` when measurement detects overflow. At `720px` and below, the collapsed quote shows exactly its first sentence; the remaining sentences stay in the same blockquote, hidden from display and keyboard navigation until expansion. A single-sentence quote needs no toggle, regardless of its line count. Phone expansion uses immediate natural flow. Multi-card Home rows may reduce one preview from four lines to three when header geometry requires a level collapsed row.

The outer Home panel keeps its collapsed border and background. An expanded card may extend below it while an invisible reserve preserves normal document flow for later sections. Home recommendation cards use an opaque theme-matched fill so their color remains stable across the panel boundary.

The verification link sits at the right of the first name line, including when the name wraps, and pairs the current-color shield with a reserved-width text label. It uses `--color-recommendation-verification` at rest and `--color-recommendation-verification-interaction` for hover and keyboard focus: Light uses `#095eb1` and `#084f96`; My mode and Dark use `#79bcff` and `#65b2ff`. Those colors retain at least 4.5:1 contrast on recommendation, card, and strong-card surfaces. Verification stays background-free and does not shift its box during interaction; its label becomes bold and underlined while the icon follows the same semantic color.

Quote links remain part of the prose. They become brighter and underlined on hover or focus without adding a background or changing line layout. Expansion controls preserve `aria-expanded`, `aria-controls`, and reduced-motion behavior.

## Footer

The footer is a normal-flow progressive disclosure, not a fixed overlay. Every pathname starts with a fresh compact copyright row. New user downward-scroll intent can expand details when the reserved runway is reached; layout shifts, route restoration, and programmatic scroll changes cannot. The `Details` and `Collapse` button remains the device-independent control.

Expanded details use identity, notices, and resources columns. Automatic collapse is deferred while focus remains inside. Manual collapse suppresses immediate reopening until the interaction region is exited. Route changes reset the disclosure state.

Footer state may animate width, padding, grid-row height, opacity, and small translation. It must not animate blur or scale, block native scrolling, or change total document length when it opens.

## Buttons, links, and chips

- Use buttons for actions and links for navigation.
- Use `SmartLink` when a destination may be internal, external, or email.
- Keep external new-tab destinations on `noopener noreferrer`.
- Give every icon-only control a specific accessible label.
- Use native disabled behavior for unavailable controls.
- Keep chips short and non-interactive unless their component is explicitly a button.

### Hover Base 1

`hover-base-1` is the shared visible interaction treatment. Combine it with the narrowest modifier that describes the control:

- `--inset` keeps the surface within a segmented edge;
- `--compact` uses tighter geometry for utility controls;
- `--inline` uses card-radius text-link geometry;
- `--solid` layers interaction over a primary fill;
- `--route` supplies the server-rendered active-route fallback.

Use `aria-current`, `aria-pressed`, `aria-expanded`, or native disabled state to express semantics. The one state pseudo-element uses a solid role token and `pointer-events: none`; no sheen or traveling highlight is permitted. Reduced motion disables lift, arrow travel, and route-indicator travel while preserving state colors.

## Contact feedback

The verification well reserves normal (300 by 65 pixels) or compact (150 by 140 pixels) widget space, plus status and recovery rows, throughout security states. The actual widget and any visible status are centered inside that fixed well; the recovery row appears only with its retry control. Pending verification labels use semantic progress base and highlight tokens. The text-only clipped highlight is the narrow approved exception to the no-gradient rule; all surfaces remain solid. Later form steps fit their content. Contact outcome banners render through a body portal, centered at the viewport top with safe-area spacing and a 680-pixel maximum width. The three-card stack sits above navigation and below dialogs, exposes 10-pixel peeks, and expands into scrollable readable cards. Errors use danger tokens and successes use success tokens in every theme. The shared icon-button primitive supplies a 44-pixel X with transparent resting surface/border and visible Hover Base 1 treatment. Field feedback remains beside inputs. See [Contact System](../security/CONTACT_SYSTEM.md#contact-notifications) for timing and recovery.

## Motion

Motion supports state and orientation. Prefer opacity and transform. Shared detail disclosures, recommendation disclosure, Home Education disclosure, and footer grid rows are documented exceptions where a bounded layout transition communicates state.

The role rotation, route indicator, header state, mobile rail drift, theme disclosure, research and experience details, recommendation expansion, footer disclosure, and scroll reveals have explicit reduced-motion behavior. Skeletons are static. See [Animation guidelines](ANIMATION_GUIDELINES.md) for exact timing and constraints.

## Loading states

Route `loading.tsx` files use static, solid skeletons shaped like their destination. Body placeholders contain no fake prose or controls. `RouteHeaderSkeleton` is the single copy-shaped exception: it reuses the exhaustive canonical route-header registry as transparent, noninteractive ink inside an `aria-hidden` header so real typography determines responsive line fragments over the solid skeleton surface. Page roots expose one labelled busy region. Skeletons do not justify client-side content fetching.

See [Skeleton loading guidelines](SKELETON_LOADING_GUIDELINES.md).

## Responsive behavior

The style system uses focused thresholds at 980, 860, 720, 620, 520, 480, and 380 CSS pixels.

- Desktop navigation yields to the fixed mobile bottom dock at `980px` and below.
- The mobile rail owns horizontal overflow without creating document-level overflow, and its route and action controls move as one continuous sequence.
- At `721–980px`, Home keeps the greeting first, then a compact portrait/name and contact-details row, then About/work/academic details. The row uses `minmax(160px, 0.8fr)` and `minmax(280px, 1.2fr)` columns, a `var(--space-6)` gap, a `clamp(150px, 20vw, 184px)` portrait, 44px contact rows, wrapping labels, and a centered single-column no-contact fallback. Above `980px` and at `720px` and below, their established layouts remain unchanged.
- At `721–860px`, Home section surfaces use 20px padding and 16px internal gaps; Experience and Education rows use 12px gaps and 16px vertical padding. Research and Project cards stay single-column while Skills and Recommendations stay two-column; only the phone layout collapses those latter grids.
- Profile and academic grids collapse as available width narrows.
- Skills and featured grids reduce columns without changing content order.
- Expanded footer columns become one column below 720px.
- Buttons and labelled icon links may become full-width on narrow screens.
- Long links, metadata, and resource labels wrap without horizontal overflow.
- Solid tiers and border contrast remain distinct on smaller viewports.

Use an existing threshold when possible and test the layout immediately above and below it.

## Accessibility requirements

- Preserve one H1 per page and logical heading order.
- Keep keyboard access, visible focus, and touch target geometry.
- Pair visual state with native or ARIA state.
- Keep dialogs labelled and modal with focus management.
- Respect reduced motion without hiding content or controls.
- Use meaningful image alt text and empty alt text for truly decorative duplication.
- Keep skeletons and decorative animation out of the accessibility tree.
- Verify all themes at zoom and narrow widths.

See [Accessibility](ACCESSIBILITY.md) for the verified contracts and current limitations. Do not claim formal conformance without a dedicated audit.

## Image strategy

The static export sets Next.js images to unoptimized mode. Components use ordinary image elements with explicit dimensions where practical, eager loading for the primary portrait, and lazy loading for supporting marks.

Every file under `public/` is directly retrievable. Use an approved asset, a safe root-relative path, and useful alt text. Do not use an unverified or unrelated image merely because it exists in the asset tree.

## Adding or changing a component

1. Start with an existing layout, glass, card, link, or loading primitive.
2. Use semantic tokens for color, spacing, radius, shadow, and motion.
3. Confirm structure and accessible state before adding animation.
4. Add fine-pointer hover only after keyboard focus behavior exists.
5. Implement reduced-motion behavior with the interaction.
6. Test System in both device schemes plus Light, My mode, and Dark at desktop, mobile, and 200 percent zoom.
7. Add or update component and CSS-contract tests.
8. Update this guide when the change creates a reusable rule.

For file ownership and cross-cutting changes, see [Project structure](../architecture/PROJECT_STRUCTURE.md) and [Maintenance](../development/MAINTENANCE.md).
