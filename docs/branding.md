# Branding assets

Where the org-roam-pocket artwork lives and how it is used.

| File                                                 | Size                       | Used for                                                                                                                                                                                                |
| ---------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/assets/banner.jpg`                             | 1600 x 534, JPEG           | The README banner (cream background baked in, so it reads the same on GitHub's light and dark pages). Not part of the app bundle.                                                                       |
| `apps/web/public/icons/icon-192.png`, `icon-512.png` | 192, 512 px, PNG, no alpha | Web app manifest icons (`purpose: any`).                                                                                                                                                                |
| `apps/web/public/icons/icon-maskable-512.png`        | 512 px, PNG, no alpha      | Manifest icon (`purpose: maskable`): the art is scaled to sit inside the central 80% safe circle of the same cream background.                                                                          |
| `apps/web/public/apple-touch-icon.png`               | 180 px, PNG, no alpha      | iOS home-screen icon (full-bleed square; iOS rounds the corners).                                                                                                                                       |
| `apps/web/public/favicon.ico`                        | 16, 32, 48 px              | Browser tab icon: the mark on a small cream tile.                                                                                                                                                       |
| `apps/web/src/brand/mark-96.png`                     | 96 px                      | The in-app mark (`BrandMark`): the sidebar title on wide screens and More > About on phones. It sits on its own cream tile so the dark-brown outline stays legible in the light, sepia and dark themes. |

The install icons (manifest and apple-touch) come from the sepia-background artwork; the favicon and the in-app mark come from the transparent logo placed on a cream tile. The full-size originals (a 1254 px logo and a 2048 px banner) are not committed.

`apps/web/public/` is copied as is into the build (`dist/`), served by `apps/api/src/static.ts` (`/manifest.webmanifest`, `/favicon.ico`, `/apple-touch-icon.png`, `/icons/<file>`). The service worker does not precache them (it caches the emitted bundle only); they load from the network.
