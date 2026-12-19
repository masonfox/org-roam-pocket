# Tasks

## 1. Viewport

- [x] 1.1 `keyboard.ts`: `useKeyboardUp()` and `useVisualViewportBox()` (height and offsetTop).

## 2. Docked toolbar

- [x] 2.1 `DockedToolbar.tsx` (role toolbar, name "Formatting", equal columns, 44px targets); `ActionButton` gets a `fill` prop.
- [x] 2.2 `useEditorToolbar`: `docked` option and `showDocked` (shown whenever the phone layout is in use, not tied to focus). `EditorToolbar`: docked footer (toolbar then `footer`, one row in landscape), still inside `data-accessory-bar-host`.
- [x] 2.3 `setup.ts`: `barHeight` option (0 for a section field).

## 3. Section card

- [x] 3.1 `SectionEditor.tsx`: slot + fixed card above the keyboard (top = offsetTop + safe area + 8, height = visual viewport - 16), field `flex-1` (min 72px, scrolls), toolbar and actions `flex-none`, no `editorBarPadding`.
- [x] 3.2 Save and Cancel right-aligned, Cancel then Save in the DOM.

## 4. Spec and docs

- [x] 4.1 Deltas: note-editor "Bar follows the keyboard", journal-today "Edit a heading in place" (Save and Cancel reachable, Landscape).
- [x] 4.2 `docs/inline-edit.md`.

## 5. Tests

- [x] 5.1 Unit: `SectionEditor.docked.test.tsx`.
- [x] 5.2 e2e: `keyboard-emulation.ts`, `section-toolbar.spec.ts`, `inline-edit.spec.ts`; screenshots regenerated.

## 6. Release

- [x] 6.1 Root version 0.2.1 → 0.2.2 (`package.json`, root entries of `package-lock.json`).
- [x] 6.2 lint, typecheck, unit tests, contrast, hygiene, e2e; Multi Review; QA pass.
