# Tasks

## 1. Org package

- [x] 1.1 Add `orgLink({path, description})` in `link-make.ts`; make `orgIdLink` delegate to it with no output change; tests for escaping of `[`, `]`, backslashes and blank description
- [x] 1.2 Add `linkAt(text, pos)` returning the bracket link range, unescaped target and description (null outside a link); tests incl. escaped brackets and multi-line

## 2. Insert flow

- [x] 2.1 Add URL detection (`detectUrl(query)`) with tests: schemes, `www.` promotion, plain words, `a:` single letter
- [x] 2.2 Widen `LinkTarget` to the id/url union; `linkInsertion` builds either; keep `[[` trigger and selection rules; update `link-insert.test.ts`
- [x] 2.3 Picker: Web link row first and highlighted, optional Text field (hidden when text is selected), new placeholder; Enter picks the highlighted row; component tests
- [x] 2.4 ID-lock refusal toast for web links; test

## 3. Edit flow

- [x] 3.1 Link action (button and Mod-k) checks `linkAt` at the selection head and opens the picker in edit mode, else insert
- [x] 3.2 Edit sheet: target and text fields, note title shown for `id:` targets, "pick a note instead", Save, Remove, Cancel
- [x] 3.3 Save and Remove as one transaction over the link range, all-or-nothing under the ID lock; tests for CRLF and surrounding text untouched

## 4. Verify

- [x] 4.1 Playwright: phone flow select word, Mod-k, paste URL, Enter; edit an existing link; note insert regression
- [x] 4.2 Update `openspec/specs/link-picker` via archive; run lint, typecheck and the full test suite
