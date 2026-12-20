# Tasks

## 1. Adapter

- [ ] 1.1 `editor/textarea-view.ts`: `TextareaView` presenting a textarea (virtual `* ` heading prefix) as the `EditorView` subset the toolbar hook uses (`state`, `dispatch`, `focus`, `contentDOM`, `hasFocus`, `coordsAtPos`).
- [ ] 1.3 Move `ACCESSORY_BAR_HEIGHT` to `keyboard.ts` (no CodeMirror) so Today can use it; `AccessoryBar.tsx` re-exports it.
- [ ] 1.2 `useEditorToolbar.trackFocus`: a field already focused at mount counts as focused.

## 2. Composer toolbar

- [ ] 2.1 `journal/ComposerToolbar.tsx` (default export, lazy): `useEditorToolbar` + `EditorToolbar` over the textarea; SECTION_ACTIONS, offline without link.
- [ ] 2.2 `TodayScreen.tsx`: mount for Quick Add (after first focus) and the subtopic form (while open), touch only; Quick Add dock lifted by the bar height while it shows; subtopic form scroll margin includes the bar.

## 3. Tests

- [ ] 3.1 Unit: `textarea-view.test.ts`, `ComposerToolbar.test.tsx`.
- [ ] 3.2 e2e: `today-composer.spec.ts` phone cases with the emulated keyboard.

## 4. Release

- [ ] 4.1 Root version 0.3.9 → 0.3.10 (`package.json`, root entries of `package-lock.json`).
