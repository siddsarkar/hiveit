# hiveit brand assets

The mark is a squared lowercase "h" whose two stems read as chart bars, with a blue data
point over the shorter stem so the icon also reads as "hi". Every file here is generated
from the same geometry; edit the SVGs, not the PNGs.

| File | Use |
| --- | --- |
| `logo.svg` | Combination mark for light backgrounds. README, docs, slides. |
| `logo-dark.svg` | The same mark in white for dark backgrounds. |
| `icon.svg` | The mark alone, ink on transparent. Favicons, inline UI. |
| `icon-dark.svg` | The mark alone in white. Dark UI, OG cards. |
| `icon-tile.svg` | The mark on a rounded near-black tile. Avatars and app icons. |
| `icon-tile-512.png` | The tile rasterised: GitHub organisation / repository avatar, Docker Hub, npm. |
| `social-preview.png` | 1280x640 for the repository's social preview (Settings, General, Social preview). |

Colors: ink `#18181b`, accent `#2a78d6`, paper `#ffffff`. The wordmark is Inter Bold at
-0.02em tracking, converted to outlines so it renders identically everywhere.

Where the assets are wired in:

- `README.md` uses `logo.svg` and `logo-dark.svg` through a `<picture>` element.
- `apps/docs/public/favicon.svg` and `favicon.ico` are `icon.svg`; the docs header draws the
  mark inline in `src/components/Header.astro`; OG cards take `src/assets/og-logo.png`.
- `apps/dashboard/src/app/icon.svg` is the dashboard favicon (Next.js metadata file);
  `src/components/shell/Logo.tsx` draws the mark inline.

Keep the mark whole: do not stretch it, recolour the dot, or put it on a busy background.
Clear space around it should be at least the width of one bar.
