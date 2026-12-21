# Tasks

## 1. API

- [ ] 1.1 `repo.deleteNote(path, {baseRev, device})`: commit removal with subject `#pocket: DELETE <file> - <time>`, refuse when changed since `baseRev`; tests in `apps/api/test`
- [ ] 1.2 `POST /api/notes/:id/delete`: 403 writes disabled, 503 blocked, 404 unknown, 400 root note, 409 changed; refresh index after; api tests

## 2. Web

- [ ] 2.1 `OverflowMenu`: `destructive` flag on `MenuAction`; test
- [ ] 2.2 `deleteNote` in `api/client.ts`; confirm dialog component (focus on Cancel, Escape, backlink count); tests
- [ ] 2.3 `NoteScreen`: "Delete note" item (hidden for root, disabled offline with note), delete flow, navigate back, toast with Undo via `/api/restore`; drop offline copy, draft and queued saves; tests
- [ ] 2.4 Changed-since-opened (409) message and reload; test

## 3. Wrap-up

- [ ] 3.1 Screenshots script for the menu and dialog; fold the delta specs into `openspec/specs`
- [ ] 3.2 Version bump one patch above main
