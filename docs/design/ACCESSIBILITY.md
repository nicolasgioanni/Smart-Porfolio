# Accessibility

Smart Portfolio uses semantic HTML, keyboard-operable controls, visible focus treatment, reduced-motion handling, and explicit interaction state. These are implementation requirements and verified practices, not a claim of formal Web Content Accessibility Guidelines conformance.

## Scope and authority

Accessibility behavior is implemented across route components, shared layout and navigation, interactive portfolio components, the contact form, and CSS. Component tests verify many contracts, but automated tests do not replace keyboard, screen-reader, zoom, contrast, and responsive review.

Primary sources are `src/app/`, `src/components/`, and the focused style sheets under `src/styles/`.

## Page structure

- The shared shell renders one `<main>` landmark between the site header and footer. A first-focus `Skip to content` link targets it.
- Home uses the profile greeting as its single H1.
- Detail and contact routes use `PageIntro` to render their single H1.
- Legal routes use `LegalDocument` for their H1 and effective-date structure.
- Major Home regions and detail cards use descriptive headings and labelled sections.
- Footer link groups are navigation landmarks with distinct labels.

When adding a route, preserve one descriptive H1 and do not choose heading levels for visual size. Use `PageContainer`, `PageIntro`, and `SectionHeader` when their structure fits.

## Navigation

Desktop and mobile navigation are separate presentations of the same generated item list.

- Both navigation landmarks have accessible labels.
- The active route uses `aria-current="page"`.
- The animated desktop indicator is decorative.
- The mobile bottom dock exposes every primary route as a direct link with no disclosure or duplicated accessible copy.
- The route rail uses native horizontal scrolling, so touch, pointer, wheel, and keyboard users can reach hidden links in canonical order.
- Native hard clipping marks horizontal overflow without changing link names, order, focusability, or semantics.
- GitHub, LinkedIn, Email, and theme controls follow the route links inside the scrolling rail. The optional Pause/Resume button stays beside the rail.
- External HTTP destinations that open a new tab use `noopener noreferrer`.

The Contact, Contact Terms, Privacy, Terms, and Security routes are intentionally available from the footer rather than primary navigation.

## Theme control

The theme disclosure is a labelled button with `aria-expanded` and `aria-controls`. System, Light, My mode, and Dark preferences form a labelled group and expose selection with `aria-pressed`. System is a behavior rather than a fourth palette: it announces the effective Light or Dark result from the device preference, while the corresponding manual palette button remains unpressed. My mode retains the internal `navy` value so existing saved choices continue to work.

Keyboard focus opens the disclosure. Tab from the final choice continues to the next control in page order, including when the mobile menu is mounted at the end of the document. Shift+Tab from the first choice and Escape return focus to the trigger. Closed options use `tabIndex=-1`. Before hydration, a valid `portfolio-theme` override is applied first; without one, the device color preference selects Light or Dark. System changes continue to update the page until the visitor chooses a manual override.

Theme changes must preserve readable text, visible focus, borders, disabled states, selection, and status colors. Formal contrast conformance is not asserted by an automated audit, so contrast remains a manual verification requirement.

## Focus treatment

Interactive controls use shared focus-visible styles and semantic tokens. Forced-colors mode uses the system Highlight color for a visible focus outline. Do not remove outlines without providing an equally visible replacement. Hover-only behavior must have a keyboard equivalent, and selected state must not rely on color alone when an ARIA state is available.

The desktop header expands when focus enters it so compact visual behavior does not hide keyboard controls. Focusing or otherwise interacting with the mobile rail pauses its automatic motion. Focus within the navigation shell holds it still; after focus leaves and five seconds pass without another interaction, drift resumes from the current position. An open theme menu also holds the pause. When the rail overflows and motion is allowed, a labelled Pause/Resume control persists the visitor’s choice locally across routes and visits; reduced motion disables drift and omits that control. The footer defers automatic collapse while focus remains inside expanded details, except that a route transition replaces the old disclosure with a fresh compact instance.

At `721–980px`, the Home profile remains in its document order—greeting, profile/contact block, then details—while CSS presents the profile block as a two-column row. Contact labels wrap, retain at least 44 CSS-pixel rows, and keep a centered single-column portrait fallback when no contacts are available. This visual compaction does not use DOM reordering or viewport JavaScript.

## Dialogs and disclosures

### Shared dialogs

Profile previews, interactive portfolio skills, project skills, and other modal media use the shared `ModalDialog` implementation. It:

- exposes `role="dialog"`, `aria-modal`, and an accessible name, with an optional description;
- moves focus to the close control after opening;
- traps Tab and Shift+Tab within the dialog;
- closes on unconsumed Escape, backdrop activation, or the close button; nested controls can consume Escape before the dialog;
- restores focus to the originating trigger;
- prevents background scrolling while open;
- removes its fade delay when reduced motion is requested.

Each consumer supplies its own accessible name, optional description, initial-focus control, and trigger reference. The optional `in-place` presentation keeps its child DOM mounted while inactive, then uses a native dialog in the top layer when opened. Its inactive native wrapper keeps a self-contained inline-player accessible name and omits explicit dialog role, modal state, and focusability. The media remains mounted and usable before and after fullscreen presentation. The shared layer owns portal rendering, focus containment through the complete exit transition, Escape and backdrop dismissal, exact background-scroll restoration, reduced-motion timing, and trigger-focus restoration. When dialogs overlap, only the topmost dialog handles interaction until it exits. An ancestor containing a native top-layer dialog remains outside `aria-hidden` so it does not hide its active descendant; the native modal makes surrounding content inert. Skills without the complete explanatory field set render as non-interactive badges.

### Profile image preview

The header profile image opens a labelled modal preview through the shared dialog layer. Its close button receives initial focus, keyboard focus remains inside the preview, and dismissal restores focus to the profile-image trigger.

### Research and Experience details

The Research and Experience headings, summaries, and detail controls each share one page-introduction surface. The descriptive H1 and summary remain available when a collection is empty, while its detail control is omitted because there is no content to switch.

The visible `Detail` text sits beside an `Overview` and `Technical` button group with a context-specific accessible name. Each button exposes the selected depth with `aria-pressed` and keeps a minimum 44 by 44 CSS-pixel target for every pointer capability. A concise visually hidden polite live region announces depth changes without adding explanatory copy to the layout or repeating every project or role.

Each expandable evidence row is a native button with `aria-expanded` and `aria-controls`; its panel is a labelled region and is `aria-hidden`, inert, and pointer-inactive while closed or closing. When it is open, the labelled detail scrollport is in the tab order. It caps only a long desktop body at `60dvh`, so a keyboard user can use Arrow or Page keys before tabbing to the next row while shorter content retains its intrinsic height. Research and Experience each keep one selected row across the full route. Escape closes the selected row and leaves focus on its trigger. A noninteractive card-header or card-body click and an outside click close it after the target control can activate; links and text selection retain their normal behavior. Above `980px`, moving keyboard focus out of the selected row also dismisses it, while mobile pointer focus never preempts a targeted click. Each graphical-abstract thumbnail is a labelled native button; its decorative thumbnail avoids a duplicate announcement, while the enlarged dialog image carries the specific scientific alternative text. The dialog opens on a visible close control and supports Escape, backdrop dismissal, focus containment, and trigger-focus restoration. Unknown projects without media keep a concise labelled fallback diagram. Research route organization marks use the authored logo alt because the simplified card header does not repeat the organization as text. An unpublished resource is a native disabled button named `&lt;label&gt; — not yet published`, never a link or a faux disabled element; its visible label stays exactly as authored.

### Research video

CytoCV's self-hosted supplementary video server-renders native controls with no autoplay, metadata-only preload, inline playback support, and an enabled synchronized English captions track. `ResearchVideoPlayer` progressively replaces the controls after hydration, sharing the same labelled 44px transport buttons inline and enlarged. The centered play/pause control and bottom bar reveal on pointer activity, fade after four seconds without pointer movement, and hide on pointer exit, including while paused. Keyboard-visible focus, scrubbing, open settings or volume controls, media feedback, and touch reveal keep them operable. Its action groups keep play and sound first, with captions, settings, and fullscreen at the opposite end. Smaller visible icon surfaces do not reduce their labelled hit targets.

The sound button toggles mute directly. Its adjacent `100px` wrapper keeps a `96px` native range track, thumb, focus treatment, and accent visible after hover, keyboard focus, or touch activation; it remains available during focus or dragging and leaves the focus order when collapsed. Settings open to a compact root menu with the exact `Playback speed: 1x` label. Its playback-speed row enters a speed view and focuses a native `Playback speed` range with `0`–`5` indices, an `aria-valuetext` rate, and the standard Arrow, Home, and End behavior. The range maps to `0.5x`, `0.75x`, `1x`, `1.25x`, `1.5x`, and `2x`, updates playback without closing the view, and shows the selected rate with the `0.5x` and `2x` endpoints. When native playback supplies a non-preset rate, the row, readout, and `aria-valuetext` retain that actual value while the range thumb indicates the nearest indexed stop until a visitor changes it. Its icon-only Back control is named and titled `Back to video settings`. Inactive views are immediately inert, aria-hidden, and pointer-inert while a stable-width, clipped shared-grid viewport finishes their visual transition; the active view alone determines the panel height. Escape or Back returns from the speed view to the root menu and restores the current speed-row focus; the next Escape closes the root menu before reaching fullscreen or modal dismissal. Keyboard opening moves focus into Settings; Tab at its boundaries exits to the adjacent toolbar control and closes the menu. Fine-pointer menu rows may be compact while coarse-pointer rows retain 44px targets. The enlarged-view action lives in the settings root and returns dialog focus to that persistent settings trigger. Loading, playback failure, and completion are politely announced without announcing every timestamp or caption cue. Captions remain exposed in native and enhanced playback; the reviewed transcript artifact is intentionally unlinked and playback failures do not direct visitors to it.

Enhanced captions use browser-parsed active cues. Toggling captions retains its outgoing aria-hidden visual cue for a 180-millisecond fade, cancelling the exit for rapid re-enabling; inline and mobile enlarged/fullscreen presentation hands lower and raised aria-hidden layers off over 200 milliseconds. Both mobile layers share typography and wrapping, with measured positions near the contained picture that avoid visible transport controls. A compact caption collision or open compact settings can hide the redundant center play/pause control; the transport bar retains its accessible Play/Pause action. The named player becomes a keyboard tab stop while that center control is suppressed, focus reveals the transport, and a center control that already owns focus remains visible. Those visual layers never produce a duplicate announcement. Native and picture-in-picture presentation changes use the native track immediately, and reduced motion applies every caption state immediately. The native track resumes visible captions for fallback and native presentation modes; no second caption parser or runtime content fetch is introduced. Inline/enlarged handoff pauses both players and preserves time, mute, volume, speed, and caption preference. Entering or leaving container fullscreen keeps the same media element and playback state. When container fullscreen is unavailable or fails, the shared persistent in-place dialog fills the webpage and preserves that same media element. Its named exit control restores the originating inline or enlarged view without closing an enclosing popup. A failed fallback leaves the current player usable and announces the failure. Picture-in-picture and externally initiated native-video fullscreen retain separate presentation state and native captions. Shared dialog focus stays within its active fullscreen descendant; nested settings consume Escape before fullscreen or modal dismissal. The enlarged media close control stays visible outside fullscreen. Review captions and visual descriptions against the source whenever the asset changes; see [Research media](../content/RESEARCH_MEDIA.md) for the current integrity and publication record.

### Home Education details

Each academic history entry uses a native `details` and `summary` disclosure for its supporting bullet list. The summary sits below the visible academic metadata and changes between `Show more` and `Show less`; it remains in place while the content grows below it. Keyboard Enter and Space toggle the disclosure, focus stays on its summary, and closed content is excluded from the accessibility tree. Enhanced closing content becomes inaccessible as soon as closing starts. Each entry operates independently, with no control for an empty bullet list.

Native disclosure operation and the authored content remain available without JavaScript. Enhancement preserves accurate expanded state, a visible shared focus treatment, and touch-friendly targets in every palette. Reduced motion applies the requested state immediately, including when that preference changes during a transition.

### Recommendations

Each available provenance link opens the recommendation source, and the separate `View profile` and `View recommendation` actions expose recommender-specific accessible names. The shield-check and any LinkedIn icons that accompany visible labels are decorative. External links opened in a new tab retain `noopener noreferrer`; provenance hover and focus make the label bold and underlined while the label and shield darken together, with the focus ring retained. The provenance link keeps a 32px target on precise pointers and a 44px target on coarse pointers, reserves its bold label width, stays beside the first name line as names wrap, and uses its semantic verification color on both label and shield without a layout shift.

Long recommendations expose a native button with `aria-expanded`, `aria-controls`, and a recommender-specific label. The quote stays in one blockquote and is not duplicated into a live region. At `720px` and below, only the first sentence appears while collapsed; the remainder and its links are hidden until expansion. Single-sentence quotes remain fully visible without a toggle. The detail route permits only one expanded card at a time; Escape collapses it and returns focus to its toggle, while pointer interaction outside the active card dismisses it after the clicked control activates. Above `980px`, focus entering another card also dismisses the open overlay, and only cards physically covered by it are visually dimmed without being hidden from the accessibility tree. At `980px` and below, cards expand in natural flow with no dimming; pointer focus does not collapse the current card before a newly targeted control receives its click. Reduced-motion mode changes expansion and overlap state without height or opacity transitions.

### Footer disclosure

The footer's `Details` and `Collapse` button exposes `aria-expanded` and `aria-controls`. Collapsed detail content is `aria-hidden` and inert. The footer starts compact in both modes. Its native Details disclosure opens the Notices and Resources links with a pointer or keyboard, even when application scripts fail. An open or focused native disclosure keeps its state while scripts arrive. After enhancement, layout settling and restored or programmatic scrolling cannot open it. Downward wheel, touch, pointer-scroll, or scroll-key intent can activate automatic expansion when the runway is reached. The explicit button remains available for device-independent control, and focused details are not hidden by automatic collapse within the same route.

## Project visual views

Each known project owns a labelled preview region with its preview selected initially. One centered native 44px button changes between `Architecture` and `Preview`; overlapping visual labels are `aria-hidden`, while the button exposes one action-specific accessible name and a concise current-view description. The button keeps its focus and intrinsic longest-label width while the labels crossfade. Right/Down select the workflow and Left/Up select the preview; Home and End select preview and workflow only when that control is focused. Both panels stay mounted for the 3D transition, but the inactive panel is `aria-hidden` and inert. The complete rounded media target exposes a clear `--color-media-interaction` outline on fine-pointer hover and on keyboard-visible preview/workflow link focus. The title, summary, badge, and source-first actions remain visible when the view changes. NotePal’s co-development sentence follows its summary; Parth Gupta’s LinkedIn link uses the shared external-link behavior, a decorative external-link icon, and visible hover/keyboard-focus treatment in both enhanced and no-JavaScript output. The inset footer divider is decorative.

Screenshot previews have descriptive alt text. Captured website frames fill their matched aspect ratios without distortion, while Clair uses containment to preserve its supplied desktop screenshot. The native LeetNotes preview remains readable semantic HTML, including its selected row and generated files. Diagrams expose component names and a text description of their relationships; SVG connectors are decorative to assistive technology. The initial HTML includes a linked preview and a native Architecture disclosure for the source-linked diagram. Visitors can operate it while scripts load, when a bundle fails, or with JavaScript disabled. Verify this on the built static export as well as component output, because streamed route boundaries can otherwise leave a loader visible. See [Project showcase content](../content/PROJECT_SHOWCASE.md).

## Motion and reduced motion

Motion is supplementary. Content remains present when motion is disabled.

The `prefers-reduced-motion: reduce` rules and shared preference hook disable or simplify page entrance motion, scroll reveals, Home role rotation, route-indicator travel, mobile rail return and drift, Hover Base lift, recommendation transitions, dialog fades, Research video-control and caption transitions, header and footer transitions, and smooth scrolling. Skeletons are already static. Hydrated palette changes bypass the optional View Transition fade and apply immediately. Manual mobile rail scrolling remains available.

The `enable_scroll_motion` content setting controls decorative scroll reveals. It does not replace the operating-system preference.

## Images and icons

- The Home portrait uses the portfolio owner's name as alt text.
- The portrait fallback has an accessible label and visible initials.
- Decorative affiliation marks use empty alt text when adjacent text already identifies the organization.
- Content cards use configured logo alt text or derive it from the organization or institution name.
- Icons accompanying visible labels are decorative. Icon-only controls require a specific accessible label.
- Images use explicit dimensions where their component has a known display size.

Do not publish filename-only alt text. If an image conveys no information beyond adjacent text, use empty alt text rather than repeating the label.

## Loading states

Skeleton primitives are `aria-hidden`. Page skeletons expose one labelled region with `aria-busy="true"`; body placeholders do not contain fake prose or interactive controls. `RouteHeaderSkeleton` places the exact canonical header strings inside an `aria-hidden` ancestor only to let the browser derive responsive line geometry. That ink is transparent, non-selectable, and noninteractive, so it does not add headings, readable copy, focus targets, or announcements to the accessibility tree. Static solid placeholders reserve geometry without decorative animation. Skeletons are route-transition polish and never replace available static content.

See [Skeleton loading guidelines](SKELETON_LOADING_GUIDELINES.md) for the complete contract.

## Contact form

The Contact route keeps a direct email alternative available when the Turnstile widget or delivery endpoint is unavailable.

The route begins with a visible, labelled Turnstile gate. Contact fields are not rendered until server verification succeeds. Gate loading, success, expiry, retry, and failure states remain announced through the persistent status. Loading and server-confirmation labels use a CSS-only text highlight with a readable plain-blue fallback; reduced motion keeps the label static and forced colors use system text. Retry actions restore focus to the persistent gate heading or status instead of leaving focus on a removed control. Once server verification succeeds, the internal status and retry controls are omitted while the provider’s native completion state remains centered through the 500-millisecond transition. Success enables Continue and opens the form automatically after that brief transition unless the visitor continues sooner; focus then moves into the form.

The five wizard steps provide visible labels, required-state cues, `aria-invalid`, error descriptions, focus movement, polite status updates, alert semantics, two native acknowledgement checkboxes, and a final Send button disabled until both acknowledgements are complete. Narrow layouts keep visual button order aligned with DOM and keyboard order. Delivery states remain announced while repeated Send actions are blocked. Successful delivery replaces the wizard with a standalone completion view, a decorative check beside its focused heading, and a clearly named *Send another message* action that starts a fresh gate. An expired two-hour draft exposes an explicit fresh-request action that preserves the reviewed values but requires a new UUID, Turnstile check, and start time. The hidden honeypot is removed from the tab order. Moving among data-entry steps keeps one live step and its existing heading focus target. Incoming content uses a short opacity and upward entrance while its containing frame can interpolate a single measured height; no hidden duplicate controls or live-region copies are created. Reduced motion changes steps immediately, and the verification gate remains outside the animated frame.

Enter submits the name and contact-details steps through the same form action as their visible controls; Enter in the message textarea inserts a newline. Returning from code entry to the unchanged address offers `Enter code` while its challenge remains outstanding, and a verified address offers `Continue`; explicit resend remains separate. The completion check is decorative and does not duplicate the focused heading or success announcement.

Server validation remains authoritative. Accessible client feedback does not weaken origin, schema, timing, ticket, or delivery checks.

Contact outcome notifications use a viewport-fixed body portal independent of form layout. New errors announce assertively and successes politely through separate live regions without stealing focus. The newest of at most three cards remains readable when collapsed; older cards are aria-hidden and inert until expansion by hover, focus, or tapping the exposed stack. A labelled toggle and Escape provide keyboard expansion/collapse, and every card has a 44-pixel accessible X control with visible hover/focus treatment. Dismissing or evicting a focused card restores focus to a visible card, stack control, or the previously focused page control/heading. Long message regions are keyboard-focusable and scroll within viewport bounds. Each 30-second timer pauses during hover, focus, touch-expanded reading, and document hiding. Banners expire independently while recovery and completion content remain. Reduced motion applies state changes immediately.

The verification well reserves widget, status, and recovery rows through every security state; it uses normal 300-by-65 dimensions when at least 300 pixels are available and compact 150-by-140 dimensions below that threshold. Email suffix typos display their specific error on blur and Review. Invalid fields retain red treatment, repeatable shake, error descriptions, and first-invalid-field focus. Submission completion focuses its persistent heading.

## Responsive and zoom behavior

Navigation, grids, profile panels, controls, and footer columns collapse at established breakpoints. At `980px` and below, the navigation dock stays fixed above the device safe area and the shell reserves matching bottom clearance. Long links and labels may wrap. Primary glass buttons have a 44 CSS pixel minimum height, and narrower layouts expand controls where needed.

Verify meaningful UI changes at 200 percent zoom, at the 980 and 720 pixel layout transitions, and at a narrow mobile width. Check for clipped text, horizontal scrolling, obscured focus, dialog overflow, and controls that depend on hover.

## Verification checklist

1. Confirm the route has one H1 and logical heading order.
2. Navigate every control with Tab and Shift+Tab.
3. Confirm System announces its active Light or Dark result, then verify the dual-layer focus treatment in all three palettes.
4. Operate menus, dialogs, and disclosures with the keyboard.
5. Verify active, expanded, pressed, invalid, busy, and live-region state where applicable.
6. Repeat the interaction with reduced motion enabled.
7. Inspect desktop, mobile, and 200 percent zoom layouts.
8. Check image alt text and decorative-image handling.
9. Run focused component tests, the relevant `test:e2e:*` browser suites, and `npm run verify`.

Related guidance is in the [Design system](DESIGN_SYSTEM.md), [Animation guidelines](ANIMATION_GUIDELINES.md), [Quality checklist](../quality/QUALITY_CHECKLIST.md), and [Testing](../quality/TESTING.md).
