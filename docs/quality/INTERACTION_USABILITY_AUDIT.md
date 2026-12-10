# Interaction usability audit

This review covered shared buttons and links, keyboard focus, touch targets, input recovery, motion preferences and access to content before JavaScript loads. The comparison used the public site at the time of review and a local build based on `487b0e8`. Contact requests used fixtures.

| Area | Finding | Change or retained behavior |
| --- | --- | --- |
| Header and dock | The first Tab entered repeated navigation. A visitor could interrupt the drifting dock, but could not persist that choice. | Skip to content moves focus to the main region. The dock holds while it contains focus. Pause sits outside the moving rail, persists across reloads and leaves manual scrolling available. |
| Shared actions and footer | Some compact standalone controls were smaller than 44px on touch. Focus rings that depend on shadows can disappear in forced colors. | Coarse-pointer targets have a 44px minimum. Forced colors uses the system focus outline. Pressing a shared button changes its painted surface immediately while the hit area stays still. |
| Contact | Back from the code step followed by Next could appear to do nothing during the resend cooldown. The label also hid which step would send email. | The form reopens an outstanding code for the same address. A fresh send has an explicit label. Enter submits name and details. A success mark appears when the request completes. |
| Research | Keyboard users could open settings and then skip its actions. The video scrubber's original touch target was only as tall as its track. | Focus enters settings, Tab and Shift+Tab leave through the adjacent controls, and Escape backs out of speed settings. The scrubber has a separate 44px touch row. Static readers get linked media and a captioned native player. |
| Home, Experience and Recommendations | A JavaScript-disabled visitor could lose skill details, technical evidence and parts of longer quotes. Escape outside a quote could dismiss it and move focus. | Native disclosures expose skill and narrative detail. Recommendations render the complete quote in the static page. Escape acts on the active quote. |
| Projects and previews | Screen readers encountered repeated preview links with the same generic name. | The accessible name now includes the project and destination. The existing reversible flip, stationary toggle, source links and reduced-motion behavior remain. |
| Image dialogs | Enlarged photos and graphical abstracts appeared independently of the thumbnail that opened them. | The shared dialog animates from its trigger, retains focus management and closes immediately with reduced motion. Video keeps its existing playback handoff. |
| Résumé and information pages | Their primary actions already use ordinary links and shared navigation. | These routes inherit the skip link, focus and target-size changes. Inline prose links retain their natural line height. |

## Review evidence

- The desktop comparison shows the first Tab in forced colors. The candidate exposes Skip to content. [Desktop comparison](evidence/interaction-usability/desktop.webp)
- The mobile comparison shows the dock after pausing. Its Resume control stays reachable while the rail can still be scrolled. [Mobile comparison](evidence/interaction-usability/mobile.webp)

Chromium and WebKit checks covered 320, 390, 980, 981 and 1280px across Light, Dark and My mode, plus 200% CSS zoom for reflow. Keyboard, emulated touch, reduced motion and forced colors were exercised separately. The release browser suite exercises the exported HTML with JavaScript disabled. Physical-device and assistive-technology testing remain useful follow-ups.

Extra pulses, icon blur and rubber-band motion would add movement to controls that already communicate their state. This change uses confirmation after an actual result, direct access to substantive content and a bounded transition for image previews.
