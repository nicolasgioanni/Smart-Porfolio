# Asset provenance

This register records externally sourced public assets that ship with the static portfolio. It supplements the content schema and does not grant publication permission by itself. Keep the source URL, publication status, derivative work, and review facts current whenever an asset changes.

## Organization marks

| Asset | Source and publication status | Stored derivative | Review facts |
| --- | --- | --- | --- |
| DoW Super Intelligence Office (SIO) emblem | [Official SIO website](https://www.si.mil/), footer emblem; publicly displayed on the official site. Public display alone does not establish a separate reuse license. | `public/images/organizations/sio_logo.webp` is a transparent, lossless WebP rasterization of the footer SVG’s three unmodified paths, using its light-theme colors: blue `#3c70ab` outline and navy `#20375a` interior. The wordmark was excluded. | Source and [site styles](https://www.si.mil/Portals/137/SI/Styles/si-site.css) reviewed 2026-12-08. The SVG’s original 1000 × 1000 viewBox was retained. Output: 1000 × 1000 pixels, alpha channel present, SHA-256 `6f1c16019da0dc043f0ba389d26ef459d665e0e14e0a3fe350ea983e4c36e226`. The navy interior requires a light backing on dark surfaces; the official site instead uses white interior shapes in its dark theme. |

All files under `public/` are anonymously retrievable. Before publishing another mark, verify its public status, use only the approved visual portion, document transformations here, and reference it through a safe root-relative content path.

## Project previews

Three published homepage captures retain their existing desktop `*-concept.webp` paths for workbook compatibility and add reviewed local `*-mobile.webp` variants for the narrow `4:3` frame. One supplied Clair desktop screenshot remains unchanged and intentionally has no narrow derivative. The typed registry records the exact current source dimensions and selects the narrow image with `<picture>` at `720px` and below; do not claim a device-pixel ratio the reviewed bytes do not provide. Their provenance, dimensions, limits, and display treatment are recorded in [Project showcase](PROJECT_SHOWCASE.md#provenance-and-editorial-boundaries). LeetNotes retains its separately captured raster fallback while its enhanced preview is repository-native HTML/SVG.
