# Spec: create a note from the link picker (variant 2)

Status: **proposal, awaiting Mason's decision.** Design only; nothing under `src/` changed. Source read at `dbf7354`.

## Flow

1. In a Today section field or Quick Add, open the link picker (button, `[[`, ⌘K) and type a title with no exact match.
2. "Create note “q”" opens the capture layer **over** the picker, which stays mounted beneath with its insertion point.
3. Choose a template (the existing four cards).
4. The title is prefilled with `q`; focus is in the body. Body is optional.
5. **Save & link** (⌘/Ctrl+Enter or ⌘/Ctrl+S) creates the note with its body in one commit, closes layer and picker, inserts `[[id:<id>][<title>]]`, and puts the cursor after the link. The journal field itself is **not** saved: its own Save / Add still does that.
6. **Cancel** (button, ✕, Escape, backdrop) returns to the picker. Nothing is written. With body text it asks first.

## States

| State                                      | Behaviour                                                                                                                                               | Screenshot                     |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| Empty body                                 | Save & link is enabled; the file is byte-identical to today's template output.                                                                          |                                |
| Empty / invalid title                      | Save & link disabled; the existing `TITLE_PROBLEMS` sentence shows under the title (not wired in the prototype).                                        |                                |
| Long title                                 | The input scrolls; the path wraps (`break-all`).                                                                                                        | `v2-state-error-longtitle-390` |
| Long body                                  | Only the body area scrolls; title and footer stay.                                                                                                      |                                |
| Pending                                    | "Saving…"; fields read-only; Cancel, ✕, Escape and toolbar disabled.                                                                                    |                                |
| Duplicate (409 `exists`)                   | Text stays. Message names the note; "Link to “X”" (Q76). With body text, linking first asks to discard it; changing the title keeps it.                 | `v2-state-duplicate-390`       |
| Unreachable / busy / refused               | The existing sentence (`useCreateNote`), text stays, retry.                                                                                             | `v2-state-error-longtitle-390` |
| Uncertain (504)                            | Existing sentence; draft kept. A retry that answers `exists` may mean the first attempt landed: offer "Link to “X”" and keep the draft until confirmed. |                                |
| Another create running                     | `CREATE_ONE_AT_A_TIME`, nothing sent, text stays.                                                                                                       |                                |
| Offline before opening                     | As today: the field has no link button or shortcut. Unchanged.                                                                                          |                                |
| Connection drops while writing             | Layer stays, "Creating notes needs a connection. Your text is kept on this device.", Save disabled, re-enabled on reconnect.                            | `v2-state-offline-390`         |
| Unsaved draft found                        | On the template step: "Unsaved new note “X” on this device. Restore / Discard".                                                                         | `v2-state-restore-390`         |
| Cancel with text                           | "Discard this note?" Keep editing (default) / Discard.                                                                                                  | `v2-state-discard-390`         |
| Nested link                                | The layer's picker links existing notes only.                                                                                                           | `v2-state-nested-390`          |
| Field turns read-only meanwhile (conflict) | The note is created; the link cannot be inserted. Toast: "Note created. The link was not inserted." with the note openable.                             |                                |

## Draft safety

- **Section field text:** already safe. Its save flow writes a device draft (`orp-draft:<noteId>`) as you type, even though sending is manual (verified: the key exists after typing, before Save). The layer does not unmount the field. After a reload the existing restore path reopens it.
- **Quick Add text:** lives in the shell's memory only. It survives the layer and day changes but **not a reload** (verified: empty after `page.reload()`). This change does not make it worse; see Q9.
- **New note body:** one device slot (`localStorage`, e.g. `orp-capture`) holding template, title, parent and body, written on change (coalesced like `createDraftWriter`), flushed on `pagehide`, deleted on 201, on confirmed Discard and on "Link to". If storage fails, say so and keep the layer open (same rule as `DRAFT_NOT_KEPT`).

## Commit model and API change

**Recommended: create carries the body.** `POST /api/notes` gains `body?: string` (proposed `maxLength` 100 000). The server writes `rendered template + body + "\n"` in the same single commit, after any `parent` line. For a MOC the text lands under `* Notes`. CRLF becomes LF; a whitespace-only body writes nothing extra.

This is an **API change**, with one trap found by testing the current server: a create with an extra `body` field answers **201 and silently drops it** (Fastify's default `removeAdditional`). So the 201 must confirm it (`bodyWritten: true`); if a client sent a body and the confirmation is missing (server rolled back), it keeps the draft and says the text was not written.

Rejected: create, then save. Two commits, a half-done state (empty note, body in conflict or unsent), and an extra read for `baseRev`.

OpenSpec deltas for the build: `note-creation` (body on create), `link-picker` (capture layer, nesting), `journal-today` (creating from the section field and composers).

## Nesting

**Depth limit 1.** The layer's picker can link any existing note but offers no "Create note"; it says "To create another note from here, save this one first." Three stacked modals (field picker, capture, body picker) is already the most a phone can carry, and a second capture would need a draft stack.

## Keyboard and focus

| Where         | Key                     | Result                               |
| ------------- | ----------------------- | ------------------------------------ |
| Picker        | Enter on the create row | opens the layer                      |
| Template step | focus on the first card |                                      |
| Title         | Enter                   | moves to the body                    |
| Body          | Enter                   | newline                              |
| Layer         | ⌘/Ctrl+Enter, ⌘/Ctrl+S  | Save & link (the `C-c C-c` analogue) |
| Layer         | Escape                  | Cancel (confirm if there is text)    |
| Confirm       | Escape                  | Keep editing                         |

- Focus is trapped by the native modal `<dialog>` (`Sheet`); only the top layer reacts to Escape.
- After Cancel: focus returns to the picker's search field. After Save & link: to the journal field, caret after the link.
- **Screen readers:** the layer is labelled "New note"; "Saving new note" on submit; errors and duplicate are `role="alert"`; after closing, a polite "Link to X inserted". The confirm is an `alertdialog`.
- **Build risk:** Chromium may close a dialog on a second Escape without firing a cancellable event. The build must test double Escape so React state and the dialog cannot disagree.

## Mobile (390px) and desktop

- The sheet sits on the keyboard (`keyboardInset`), footer pinned, body scrolls. The field's own docked bar is behind the modal and inert; it is back when the layer closes.
- **iOS keyboard after saving:** the create is a network round trip, and iOS only raises the keyboard inside a tap. The caret will be restored but the keyboard may need one tap. **Unverified: needs Mason's device.** The note editor's create flow has the same limit.
- Variant 1 in the 390px emulation (300px keyboard): "Create note" sits below the fold of the sheet and needs a scroll.
- Desktop: centred 36rem dialog. Quick Add on desktop has no toolbar today; `[[` / ⌘K behaviour there is not changed by this design (the prototype adds a hint line that is **not** part of it).

## Acceptance criteria (variant 2)

1. **AC1** In a section field, "Create note “q”" opens the capture layer; the "Create the note first" message no longer exists.
2. **AC2** The same in Quick Add and the subtopic composer.
3. **AC3** Save & link inserts `[[id:<id>][<title>]]` at the original insertion point (replacing a typed `[[query` or a selection) and places the caret after it, with the field focused.
4. **AC4** The new file holds the template header followed by the typed body, in **one** commit; an empty body gives output byte-identical to today's.
5. **AC5** Cancel creates no commit and leaves the field's text unchanged.
6. **AC6** Cancel, Escape, ✕ and backdrop ask before dropping non-empty body text.
7. **AC7** The body draft survives a reload and is offered for Restore; it is removed after 201 or Discard.
8. **AC8** A duplicate title keeps the typed text and offers "Link to “X”".
9. **AC9** Every non-201 answer keeps the text and shows the existing sentence; nothing is inserted.
10. **AC10** Losing the connection while the layer is open keeps the layer and its text, even though the picker closes on going offline today.
11. **AC11** While pending, the layer cannot be dismissed and cannot send twice.
12. **AC12** The layer's picker offers no "Create note".
13. **AC13** A 201 without `bodyWritten` for a sent body keeps the draft and says so.
14. **AC14** If the field cannot take the link (read-only), the user is told the note was created and can open it.
15. **AC15** At 390px with the keyboard up, title, body and Save & link are reachable; targets at least 44px; axe clean; Escape and focus return as above.

Verification for a build: component tests (AC1–3, 5–6, 8–9, 11–12, 14), API tests (AC4, 13), Playwright at 390px and desktop (AC3, 7, 10, 15), plus one device check for the iOS keyboard.

## Findings from the source

1. Both fields pass a `noCreate` stub (`journal/SectionEditor.tsx:102-108`, `journal/ComposerToolbar.tsx:33-34`). The real app answers "Create the note first, then link it here" (`screenshots/before-390.png`). No spec asks for this; `link-picker` "No match offers creation" says the opposite.
2. `NoteScreen` already does the job with `CreateSheet` and a settle-later promise (`createFromPicker`), so variant 1 is mostly moving that into a shared hook.
3. The picker **drops a late result** once it unmounts (`PickerBody`'s `alive` ref), and both fields close it when the device goes offline or the editor turns read-only. A capture layer whose life is tied to the picker would lose typed text. It must be owned by the field's host and hold its own insertion point.
4. `POST /api/notes` silently drops unknown fields (tested: 201, file without the body).
5. Section text is drafted to the device as you type; Quick Add text is not (both tested).
6. `useCreateNote` is one-at-a-time through the status claim and joins the offline queue's admission; the layer should call it unchanged apart from `body`.
7. The note editor's "Create note" keeps today's behaviour unless Q10 is taken.

## Open questions

Each has a recommended default; `DECISION: yes` takes all of them.

1. **Which variant?** Default: **2**, built in one change.
2. **Body in the create request (API change)?** Default: yes, with `bodyWritten` in the answer.
3. **May the body be empty?** Default: yes. Save & link with no body is variant 1's result.
4. **Keep the template-card step, or default to Note?** Default: keep the cards, as Emacs asks for a template.
5. **Keep the Parent MOC row?** Default: yes, unchanged.
6. **Nesting depth?** Default: 1.
7. **Draft the new note's body on the device?** Default: yes, one slot.
8. **Confirm on Cancel?** Default: only when the body has text.
9. **Also persist Quick Add text across reloads?** Default: no, separate card.
10. **Use the same layer for the note editor's "Create note"?** Default: yes, so one row behaves one way everywhere.
11. **Button label?** Default: "Save & link".

## Not verified

- iOS Safari / installed PWA: keyboard behaviour, `--kb` with a tall sheet, three stacked dialogs.
- Screen reader output (roles and live regions are specified, not listened to).
- The prototype does not exercise CodeMirror, the real save flow or the real API.
