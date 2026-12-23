# Settings reorganisation (OpenSpec `settings-reorg`)

Harness captures, not device captures: Playwright Chromium against the built app served by `vite preview`, with `/api` proxied to the real API over a temporary local remote seeded from fixtures. All text is invented sample text. `/api/sync` is stubbed only for the writes-disabled, long-error and loading states; offline, queued, conflict and not synced are real states. Every capture is in Light and Dark unless noted.

Regenerate:

```
# 390px phone root and sub-screens (l2/)
ORP_SHOTS_DIR=$PWD/../../docs/screenshots/settings-reorg/l2 npx playwright test settings-reorg-phone-shots
# 1280px page and the 390px root (l3/after; run the same file on the parent build for l3/before)
ORP_SHOTS_DIR=$PWD/../../docs/screenshots/settings-reorg/l3/after npx playwright test settings-reorg-desktop-shots
```

## Before and after the whole reorganisation

`<a>` is `light` or `dark`. "Before" is the app as it was before the first layer; "after" is this layer.

| State                            | 390px before                                                    | 390px after                                                             | 1280px before                                             | 1280px after                                             |
| -------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------- |
| Default                          | `l3/before-original/before-390-<a>-default`                     | `l3/after/settings-390-<a>-default`, sub-screens `l2/*-390-<a>-default` | `l1/before/settings-1280-<a>-default`                     | `l3/after/settings-1280-<a>-default`                     |
| 200% text                        | `l3/before-original/before-390-<a>-text200`                     | `l3/after/settings-390-<a>-text200`, sub-screens `l2/*-390-<a>-text200` | `l1/before/settings-1280-<a>-text200`                     | `l3/after/settings-1280-<a>-text200`                     |
| Long title and error, writes off | `l3/before-original/before-390-<a>-long-values-writes-disabled` | `l2/{root,sidebar,sync}-390-<a>-long-values-writes-disabled`            | `l1/before/settings-1280-<a>-long-values-writes-disabled` | `l3/after/settings-1280-<a>-long-values-writes-disabled` |
| Loading (dashes)                 | `l3/before-original/before-390-<a>-loading`                     | `l2/{root,sync}-390-<a>-loading`                                        | `l1/before/settings-1280-<a>-loading`                     | `l3/after/settings-1280-<a>-loading`                     |
| Offline                          | `l3/before-original/before-390-<a>-offline`                     | `l2/{root,sidebar,sync}-390-<a>-offline`                                | `l1/before/settings-1280-<a>-offline`                     | `l3/after/settings-1280-<a>-offline`                     |
| Queued                           | `l3/before-original/before-390-<a>-queued`                      | `l2/{root,sync}-390-<a>-queued`                                         | `l3/before-original/settings-1280-<a>-queued`             | `l3/after/settings-1280-<a>-queued`                      |
| Conflict                         | `l3/before-original/before-390-<a>-conflict`                    | `l2/{root,sync}-390-<a>-conflict`                                       | `l3/before-original/settings-1280-<a>-conflict`           | `l3/after/settings-1280-<a>-conflict`                    |
| Not synced                       | `l3/before-original/before-390-<a>-not-synced`                  | `l2/{root,sync}-390-<a>-not-synced`                                     | `l1/before/settings-1280-<a>-not-synced`                  | `l3/after/settings-1280-<a>-not-synced`                  |
| Sepia with Dark in effect (Dark) | `l3/before-original/before-390-dark-sepia-in-dark`              | `l2/{root,appearance}-390-dark-sepia-in-dark`                           | `l1/before/settings-1280-dark-sepia`                      | `l3/after/settings-1280-dark-sepia-in-dark`              |

All names end in `.png`.

## Page height

| Page                | Before the reorganisation | After L1/L2 | After L3 |
| ------------------- | ------------------------- | ----------- | -------- |
| 390px, default      | 2077                      | 844         | 844      |
| 390px, 200% text    | 3101                      | 1046        | 1046     |
| 1280×800, default   | 1734 (4 tile rows)        | 1566 (3)    | 1350 (3) |
| 1280×800, 200% text |                           | 1924        | 1887     |

No capture scrolls sideways (`l3/*/heights.json`).

## Layers

| Folder               | What it holds                                                                           |
| -------------------- | --------------------------------------------------------------------------------------- |
| `l1/`                | Compact theme tiles: the one page before and after, 390px and 1280px                    |
| `l2/`                | Phone root and sub-screens, 390px                                                       |
| `l3/before`          | The parent layer (L2) at 1280px, and its 390px root                                     |
| `l3/after`           | This layer: the desktop page with the section nav; the 390px root, unchanged            |
| `l3/before-original` | The app before the reorganisation: 390px in every state, and 1280px queued and conflict |
