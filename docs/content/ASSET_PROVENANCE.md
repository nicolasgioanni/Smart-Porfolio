# Asset provenance

This register records externally sourced public assets that ship with the static portfolio. It supplements the content schema and does not grant publication permission by itself. Keep the source URL, publication status, derivative work, and review facts current whenever an asset changes.

## Organization marks

| Asset | Source and publication status | Stored derivative | Review facts |
| --- | --- | --- | --- |
| DoW Super Intelligence Office (SIO) emblem | [Official SIO website](https://www.si.mil/), footer emblem; publicly displayed on the official site. Public display alone does not establish a separate reuse license. | `public/images/organizations/sio_logo.svg` retains the footer SVG’s three unmodified paths and official colors: blue `#3c70ab` outline, navy `#20375a` interior in light mode, and white `#fff` interior in dark mode. The wordmark was excluded. | Source and [site styles](https://www.si.mil/Portals/137/SI/Styles/si-site.css) reviewed 2026-12-08. The viewBox was tightened from `0 0 1000 1000` to `100 100 800 800` to improve legibility at small sizes without clipping. The transparent SVG uses only local styles, views and paths, with no scripts or external references. Its media query supplies the default; explicit fragment views let the employer presentation follow the selected page theme when an embedded SVG does not inherit it. SHA-256 `978b9b6d73e8a318710774a36c709227c0ea9be1bf3b88a65b3f378a4947d101`. |

All files under `public/` are anonymously retrievable. Before publishing another mark, verify its public status, use only the approved visual portion, document transformations here, and reference it through a safe root-relative content path.

## Project previews

Three published homepage captures retain their existing desktop `*-concept.webp` paths for workbook compatibility and add reviewed local `*-mobile.webp` variants for the narrow `4:3` frame. One supplied Clair desktop screenshot remains unchanged and intentionally has no narrow derivative. The typed registry records the exact current source dimensions and selects the narrow image with `<picture>` at `720px` and below; do not claim a device-pixel ratio the reviewed bytes do not provide. Their provenance, dimensions, limits, and display treatment are recorded in [Project showcase](PROJECT_SHOWCASE.md#provenance-and-editorial-boundaries). LeetNotes retains its separately captured raster fallback while its enhanced preview is repository-native HTML/SVG.
