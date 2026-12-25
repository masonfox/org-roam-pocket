# Design: create a note from the link picker in Today and Quick Add

Surface archetype: **modal capture over an editing surface**. The journal field stays the place you are; the new note is a short visit on top of it.

Companion files: [SPEC.md](SPEC.md) (behaviour, criteria, findings, open questions), [prototype.html](prototype.html), [screenshots/](screenshots/).

## Using the prototype

Open `prototype.html` in a browser (self-contained, no server). The top bar switches **variant** (1 Sheet reuse, 2 Capture layer ★, 3 Buffer sketch) and **field** (Section field, Quick Add). "States & theme" forces offline, a slow server, duplicate, unreachable and "another create running", toggles the fake phone keyboard, and switches Gruvbox Dark / Pocket Light.

Run the same flow in variants 1 and 2: type in the field, tap the link button (or type `[[`, or ⌘K / Ctrl+K), type a title that does not exist, tap "Create note “…”". The link lands and the cursor is back after it.

URL shortcuts: `?v=1|2|3&field=section|quick&theme=light&chrome=0`.

The journal screens, template cards and title step are markup and compiled CSS captured from the built app (commit `dbf7354`, fixture notes). The capture layer is new. The server, search and keyboard are faked. The section field is a plain `contenteditable` standing in for CodeMirror; toolbar buttons other than Link and the field's own Save / Cancel only show a note.

## Variants

|                       | 1 · Sheet reuse            | 2 · Capture layer ★                                                  | 3 · Buffer (sketch)                                        |
| --------------------- | -------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------- |
| What opens            | the existing `CreateSheet` | `CreateSheet`'s template cards, then title **and body** in one sheet | template cards, then a full-page editor with a return chip |
| Body text             | no                         | yes                                                                  | yes                                                        |
| Cancel writes nothing | yes                        | yes                                                                  | **no**: the note is committed before you type              |
| API change            | none                       | optional `body` on `POST /api/notes`                                 | none to create; body is a second write                     |
| Field stays mounted   | yes                        | yes                                                                  | no: cursor and picker position must be saved and restored  |
| Size of build         | small (wiring)             | medium                                                               | large                                                      |

**Recommendation: variant 2.** It is the one that matches org-roam's capture buffer: write, confirm, the link lands, you are back. Variant 1 fixes the dead end but leaves you with an empty note you have to go and find. Variant 3 has to commit an empty note before the editor can open (there is no unsaved-note editor today), so Cancel cannot mean "nothing happened", and it unmounts the field you were in.

Variant 1 is also a safe first slice of variant 2, if Mason wants the dead end gone sooner.

## Tokens (lifted from source)

Source: `apps/web/src/styles/tokens.css`, `styles/palettes.json`, `app.css`. No new colour, size, radius or shadow is introduced.

| Role           | Token                      | Gruvbox Dark          | Pocket Light          |
| -------------- | -------------------------- | --------------------- | --------------------- |
| Sheet surface  | `--raised`                 | `#32302F`             | `#FFFFFF`             |
| Page           | `--surface`                | `#282828`             | `#F8F7F4`             |
| Field fill     | `--sunken`                 | `#3C3836`             | `#ECEAE5`             |
| Text           | `--ink`                    | `#EBDBB2`             | `#1C1B19`             |
| Secondary text | `--muted`                  | `#A89984`             | `#6B6862`             |
| Rules          | `--border`                 | `#504945`             | `#E3E0DA`             |
| Primary action | `--accent` / `--on-accent` | `#83A598` / `#282828` | `#2B59C3` / `#FFFFFF` |
| Error          | `--status-error`           | `#FB4934`             | `#B3261E`             |

- Type: `type-title-sm` (Literata 600) for the sheet title, `type-ui` (Inter 500) for labels and messages, `font-reading fs-17` for title and body inputs, `font-code fs-12` for the file path.
- Radius: `--radius-lg` 16px sheets, `--radius-md` 10px fields, `--radius-pill` buttons.
- Space: `--space-1…6` (4, 8, 12, 16, 20, 24px). Targets at least 44px.
- Motion: the existing `sheet-in` / `fade-in`, `motion-safe` only.

## Layout of the capture layer

```
┌ New note ─────────────────────── ✕ ┐
│ ‹ Note · change template           │
│ Title        [Sample sprouts     ] │
│ Parent MOC                  None › │
│ Will create permanent/sample_…org  │
│ ┌────────────────────────────────┐ │
│ │ Write the note… (optional)     │ │  grows; the only scrolling part
│ └────────────────────────────────┘ │
├────────────────────────────────────┤
│ 🔗  -  TODO  :#:  Cancel [Save & link] │
└────────────────────────────────────┘
         (on-screen keyboard)
```

- **Below 768px:** full-height bottom sheet (grab handle) sitting on the keyboard (`--kb`), footer bar pinned to its bottom edge. The footer is the sheet's own row, not the fixed accessory bar, so it needs no second keyboard anchor. The prototype shows the buttons on one row at 390px; allow a wrap for large text.
- **768px and up:** centred dialog 36rem wide, not a cursor popover: there is writing to do.
- "Will write" preview becomes a one-line path. The full file preview takes the room the body needs.
