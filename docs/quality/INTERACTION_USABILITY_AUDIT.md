# Interaction usability audit

This review covered shared buttons and links, keyboard focus, touch targets, input recovery, motion preferences and access to content with JavaScript disabled. The comparison used the public site at the time of review and a local build based on `487b0e8`. Contact requests used fixtures.

| Area | Finding | Change or retained behavior |
| --- | --- | --- |
| Header and dock | The first Tab entered repeated navigation. A visitor could interrupt the drifting dock, but could not persist that choice. | Skip to content moves focus to the main region. The dock holds while it contains focus. Pause sits outside the moving rail, persists across reloads and leaves manual scrolling available. |
| Shared actions and footer | Some compact standalone controls were smaller than 44px on touch. Focus rings that depend on shadows can disappear in forced colors. | Standalone buttons in the audited touch layouts have a 44px minimum. Inline text links retain their line height. Forced colors uses the system focus outline. Pressing a shared button changes its painted surface immediately while the hit area stays still. |
| Contact | Back from the code step followed by Next could appear to do nothing during the resend cooldown. The label also hid which step would send email. | The form reopens an outstanding code for the same address. A fresh send has an explicit label. Enter submits name and details. A success mark appears when the request completes. |
| Research | Keyboard users could open settings and then skip its actions. The video scrubber's original touch target was only as tall as its track. | Focus enters settings, Tab and Shift+Tab leave through the adjacent controls, and Escape backs out of speed settings. The scrubber has a separate 44px touch row. Static readers get linked media and a captioned native player. |
| Home, Experience and Recommendations | A JavaScript-disabled visitor could lose skill details, technical evidence and parts of longer quotes. Escape outside a quote could dismiss it and move focus. | Native disclosures expose skill and narrative detail. Recommendations render the complete quote in the static page. Escape acts on the active quote. |
| Projects and previews | Screen readers encountered repeated preview links with the same generic name. | The accessible name now includes the project and destination. The existing reversible flip, stationary toggle, source links and reduced-motion behavior remain. |
| Image dialogs | Enlarged photos and graphical abstracts appeared independently of the thumbnail that opened them. | The shared dialog animates from its trigger, retains focus management and closes immediately with reduced motion. Video keeps its existing playback handoff. |
| Résumé and information pages | Their primary actions already use ordinary links and shared navigation. | These routes inherit the skip link, focus and target-size changes. Inline prose links retain their natural line height. |

## Review evidence

- The desktop comparison shows the first Tab in forced colors. The candidate exposes Skip to content. [Desktop comparison](evidence/interaction-usability/desktop.webp)
- The mobile comparison shows the dock after pausing. Its Resume control stays reachable while the rail can still be scrolled. [Mobile comparison](evidence/interaction-usability/mobile.webp)

The original Home layout checks covered 320, 390, 980, 981 and 1280px in Chromium and WebKit across Light, Dark and My mode. The original 200% reflow check used CSS zoom on Home. Keyboard, emulated touch, reduced motion and forced colors were exercised separately. The release browser suite exercises the exported HTML with JavaScript disabled. Physical-device and assistive-technology testing remain useful follow-ups.

Extra pulses, icon blur and rubber-band motion would add movement to controls that already communicate their state. This change uses confirmation after an actual result, direct access to substantive content and a bounded transition for image previews.

## Second review of the exported site

The first green PR revision, `4caf6a6`, passed its automated checks with the following issues still present.

| Reproduction | What the previous check missed | Correction |
| --- | --- | --- |
| At 390px, disable JavaScript and look for the project skills on Home. All nine example disclosures had zero-size boxes. | The desktop static-export test saw the skills. The mobile checks used the enhanced page, which intentionally hides them. | The compact static layout exposes the skills. Narrow export tests operate native disclosures by keyboard and also check the enhanced layout separately. |
| At 320px on Projects, Tab through the mobile color chooser to Dark and press Tab again. Focus left the page and the next Tab returned to Skip to content. | The test opened and closed the chooser without following the tab sequence into the page. | Leaving the last option now continues past the trigger in page order. Tests exercise forward and backward navigation, Escape, and both motion preferences. |
| Mouse-open Research video settings and switch to Tab. Focus went to fullscreen before Playback speed. | Opening with Enter followed a different, already-tested path. | Switching input methods now enters the open settings first and exits to fullscreen after its final action. |
| Compare touch targets and static evidence with the authored records. The Home SQL button was 43.31px wide at 320px. Short native summaries measured 22px high. Experience and Research omitted their authored signal labels in static mode. | The earlier checks missed short labels and sampled the first detail in each narrative mode. | The compact skill control and native disclosures have 44px touch targets. Static narrative coverage includes each section’s lead, signal, details and tools when present. |

Before the fix, sequential Tab on the 320px Projects page reached 15 stops and cycled back into the header. After the fix, the same keyboard sequence reached 36 stops, including the project links and controls. On static Home the nine restored project disclosures increased the sequence from 64 stops to 73. Both comparisons used the same content and reduced-motion setting.

A separate Chromium audit exercised the eleven public routes at 320px with touch and 1280px with a fine pointer in each of the three palettes, for 66 rendered states. The automated accessibility scan reported no violations in those states, including on the earlier revision with the keyboard and static-content issues. Native Chromium browser zoom on a 1280px window produced 640px and 320px layout viewports at 200% and 400%. All eleven routes fit horizontally at both settings.

The hosted palette check also caught an opaque center play control in Research with glass effects enabled. The compiled stylesheet had combined translucent rules while leaving a higher-specificity opaque declaration. The center and toolbar controls now share their resting fill. The disabled-glass and forced-colors treatments retain their own overrides.

The Contact timeout check held a simulated first send beyond the actual 30-second client deadline. Back and Enter code reopened verification with one send attempt. The accessibility and zoom results describe the exercised browser states. Physical iPhone Safari, spoken screen-reader output and live mail delivery were outside this review.

### Application script failures

On the previous revision, blocking application bundles at 390px left five visible Architecture buttons on Projects. Activating them did nothing. Experience, Research and Recommendations also exposed controls without handlers. Disabling JavaScript had passed because the browser displayed a different HTML branch in that case.

The first document now includes native disclosures on Home and Projects, readable evidence on Experience and Research, native Research media, complete recommendations and a compact native Details control for footer links. Projects visitors can open Architecture and follow its source link before hydration. Contact retains its direct email link. Hydrated navigation keeps the existing route skeletons.

The sealed-export browser regressions leave scripting enabled and abort real application requests. They operate the native controls, check the linked destinations, and separately interrupt Projects and Research feature bundles while other scripts load. One test opens Projects from an already interactive Home page and checks keyboard operation after the destination bundle fails. Another releases delayed scripts while a native Home disclosure is in use. This covers the failure the original JavaScript-disabled run missed.
