---
name: portfolio-interface-contracts
description: Modify Smart Portfolio components, themes, motion, dialogs, or accessibility while preserving shared interaction and rendering contracts.
---

# Portfolio interface contracts

Use for visible UI, CSS, themes, motion, dialogs, and accessibility.

Read [Design system](../../../docs/design/DESIGN_SYSTEM.md#themes), [Accessibility](../../../docs/design/ACCESSIBILITY.md), and [Animation guidelines](../../../docs/design/ANIMATION_GUIDELINES.md). Reuse existing components, selectors, validators, and test helpers.

All hydrated `data-theme` writes go through `src/lib/theme/themeTransition.ts`. Initial preference reconciliation is immediate; eligible later changes use its shared `160ms` opacity-only native View Transition. Keep the existing immediate fallbacks for reduced motion, hidden documents, unsupported transitions, failed transitions, and unchanged palettes.

Use `src/components/overlay/ModalDialog.tsx` for modal previews and evidence dialogs. Its default portal presentation and optional persistent `in-place` native-dialog presentation share one lifecycle. Inactive in-place wrappers keep a self-contained inline-player accessible name, expose their children without modal state, and remain unfocusable; fullscreen transitions must preserve the media element. Preserve its accessible name, close control, focus lifecycle, Escape, backdrop isolation, scroll lock, and reduced-motion behavior. Follow the existing Research media resolvers and previews; do not create a parallel asset or dialog path.

Keep surfaces solid and semantic. The Research video control layer is the scoped exception: it may use theme-based translucency and restrained backdrop blur with an opaque fallback. Do not extend that exception to dialogs, cards, skeletons, or page surfaces; do not add gradients, glow, decorative overlays, or independent modal lifecycle systems. Add browser coverage when scrolling, focus, responsive geometry, or browser paint is part of the contract.

Keep project switchers local and keyboard-operable, with stable geometry, linked media and inert inactive faces. Initial HTML must expose native disclosures through a bundle outage. Separate the hover wrapper, perspective scene and rotor. Clip and hide the reverse of each face, and reverse from the current transform. Preserve media focus treatment. Read [Project showcase](../../../docs/content/PROJECT_SHOWCASE.md) before replacing previews or diagrams.

For Research media, preserve `ResearchGraphicalAbstractPreview`, `ResearchVideoPreview`, and the `researchVideos.ts` resolver paths. Sanitize contributed PNGs with `scripts/stripPngMetadata.mjs`; do not raise its decoded-image, dimension, or canvas ceilings without a documented security review. Preserve the `researchVideoAssets.test.ts` byte locks, its 16 MiB video and 64 KiB-per-text-asset read ceilings, native media controls before enhancement and without JavaScript, and paused timeline/settings handoff. The reviewed transcript asset, resolver allowlist, and byte/hash integrity contract remain required, but the interface intentionally exposes no transcript link or transcript-directed fallback copy. Use `ResearchMediaDialog` for fitted Research media frames and `ResearchVideoPlayer` for both inline and enlarged playback. Preserve captions, focus-safe controls, nested Escape handling, and fullscreen behavior. Settings retain stable width, active-view height, clipped transitions, and a focus gutter; only their outer shell scrolls vertically when needed. The enhanced media frame must not pan when a settings control receives focus. Mobile enlarged/fullscreen caption anchors use the contained picture and measured control bounds, with matching lower/raised typography and the established fades. Prefer container then shared in-place fullscreen; distinguish native and picture-in-picture caption handoffs. Read [Research media](../../../docs/content/RESEARCH_MEDIA.md) when published media changes.
