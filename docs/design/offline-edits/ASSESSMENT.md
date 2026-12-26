# Offline edits to existing notes: assessment

Design only. Nothing here is built. Line references are to commit `9a6ba496` (release 0.16.0).
All examples are invented.

## Decision in brief

**Go, with the smallest version: Option A (edit a heading's section offline).** Build it in two
pull requests, the first of which only closes gaps that exist today:

1. **Safety net.** Text kept on the device can always be read and copied, and "Keep mine" stops
   discarding unrelated changes made in Emacs.
2. **Offline section edit.** The pencil works on a cached note; the change waits on the phone and
   is sent through the existing save route.

Task completion (Option B) comes after, on the same mechanism. Full-note editing (Option C) is not
recommended.

This assumes you want it often enough to matter. I have no usage data. If you rarely wish you could
change an existing note with no signal, take "not now" and still do PR 1.

The starting view was that this is the largest item because conflict handling moves onto the device.
**Partly overturned:** the merge and conflict capture stay on the server
(`apps/api/src/git/repo.ts:2941`), and the device already keeps drafts with a base revision
(`apps/web/src/editor/drafts.ts:11`). What moves to the device is holding, showing and re-sending
a change, and never stranding it.

## 1. Today

- Offline covers reading cached notes and queueing new journal or capture text. Edit, task
  completion, Move and Delete need a connection (`offline-queue` "Edit disabled offline" and
  "Completing a task needs a connection"; `journal-today` "Section actions offline").
- Pencils and pluses are off offline and on a cached copy
  (`apps/web/src/journal/useSectionEdit.tsx:224`, `apps/web/src/read/NoteScreen.tsx:914`).
- If the connection drops while a field or editor is open, the text is kept as a draft and the
  status shows Not synced (`note-editor` "Connection drops mid-edit";
  `apps/web/src/editor/useSaveFlow.ts:589`).
- A draft restored later is not sent until you act on it (`apps/web/src/editor/useSaveFlow.ts:825`).

### What can be reused

| Piece                                                  | Where                                                        | What it gives                                                                 |
| ------------------------------------------------------ | ------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Draft: `noteId`, `file`, `baseRev`, `baseText`, `text` | `editor/drafts.ts:11`                                        | The exact record an offline edit needs                                        |
| Draft states: conflict, owed, unverified               | `editor/drafts.ts:25-48`, `:425`                             | Most of the lifecycle                                                         |
| Status and screens read all drafts                     | `sync/model.ts:86`                                           | Kept changes are already listed                                               |
| Save route with `baseRev`                              | `api/src/server.ts:944`, `api/src/git/repo.ts:2975`          | Three-way merge before conflict (`sync-and-conflict` "Merge before conflict") |
| Conflict capture and view                              | `api/src/git/conflicts.ts:40`, `sync/ConflictScreen.tsx:154` | Both versions kept until you choose                                           |
| Cached `rev` and `text`                                | `api/src/server.ts:902`, `:939`; `offline/cache.ts:184`      | The server serves each pair from one commit, so it is a valid base            |
| Flush triggers and cross-tab lock                      | `offline/useQueue.ts:65`, `offline/lock.ts:11`               | Open, `online`, foreground (`offline-queue` "Flush triggers")                 |
| Lazy editor code is precached                          | `apps/web/sw-plugin.ts:26`                                   | The section field can load offline                                            |

(Web paths are under `apps/web/src/`, server paths under `apps/`.)

### What is missing

- Opening a field on a cached copy. This reverses a deliberate rule that the device copy is for
  display only (`offline/cache.ts:323`, `read/NoteScreen.tsx:478`).
- Showing the pending text in the read view, so the note does not look unchanged.
- Editing a second section of a note that already has a pending change. A field reopens only when
  one section differs from the base (`journal/useSectionEdit.tsx:175`).
- Sending drafts without the note being open. Nothing does this today.
- One pending change per **file**. Drafts are keyed by note ID, and a file can be viewed under more
  than one (`read/NoteScreen.tsx:207`).
- A way out when the save route refuses for good (next section).

## 2. What the server does today with a late save

Checked by running the save, conflict and journal routes against a temporary bare repository with
invented notes (a throwaway test, not committed). "Phone" saves against the revision it started
from; "Emacs" commits in between.

| Case                                                                                     | Result                                                    |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Emacs changed another, non-adjacent section                                              | 200, both kept                                            |
| Phone edited the last line of a section, Emacs renamed the next heading (adjacent lines) | **409 conflict**                                          |
| Same section changed on both sides                                                       | 409, both versions captured                               |
| ...then "Keep mine", where Emacs had also changed a different section                    | 200, and **the unrelated Emacs change is gone**           |
| Note deleted in Emacs, server has not pulled yet                                         | 409 conflict                                              |
| Note deleted in Emacs, server already pulled                                             | **404, no conflict record**                               |
| Note moved, same content                                                                 | 200, edit applied at the new path, old path not recreated |
| Note moved and largely rewritten                                                         | 409 conflict                                              |
| Two adjacent tasks completed, sent as two saves on one base                              | first 200, **second 409**                                 |
| The same two completions folded into one text                                            | 200                                                       |
| Same save sent again after a lost answer                                                 | 200, nothing changed                                      |
| Sent again after Emacs built on the first one                                            | 409 (a false conflict, no loss)                           |
| Sent again after Emacs **reverted** the first one                                        | 200, **the revert is undone**                             |
| `baseRev` the server does not have                                                       | 400, nothing written                                      |
| Queued journal topic sent, then an edit of that day's last topic                         | **409 conflict**                                          |
| The edit sent first, then the journal topic                                              | 200 and 200, both kept                                    |

Three of these are gaps today, reachable when a connection drops mid-edit:

1. **"Keep mine" sends the whole file** (`sync/ConflictScreen.tsx:596`), and the server commits it
   as the note (`api/src/git/repo.ts:1409`). `sync-and-conflict` "Keep mine" says the other side's
   text is then kept only in history. The older the edit, the more there is to lose.
2. **A deleted note strands the draft** (from reading, not run in the app). The 404 comes before
   any conflict is captured (`api/src/server.ts:955`). The Not synced screen offers only "Open"
   (`sync/NotSyncedScreen.tsx:101`), which shows "not found" (`read/NoteScreen.tsx:895`). The text
   is still on the device but no screen shows it.
3. **An unknown `baseRev` cannot be sent** (`editor/useSaveFlow.ts:638`). The message is clear,
   but sending again cannot succeed.

## 3. Options

Sizes are my estimate, not measured, and include tests.

|                 | A: section edits                                        | B: A plus task completion              | C: full note                   |
| --------------- | ------------------------------------------------------- | -------------------------------------- | ------------------------------ |
| Offline you can | Edit any heading's section on a cached note or on Today | Also tick non-repeating tasks and Undo | Edit anything in a cached note |
| On reconnect    | Sent on open, `online` or foreground                    | Same                                   | Same                           |
| Conflict        | Existing conflict view                                  | Same, plus the task row says so        | Same, with larger diffs        |
| Text-loss risk  | Low once PR 1 is in                                     | Low to medium                          | Medium                         |
| Device storage  | One draft per changed file, about twice the note's size | Same                                   | Same                           |
| Size            | PR 1: 400-700 lines. PR 2: 1,200-2,000                  | One more PR, 600-1,000                 | One more PR after A, 500-1,000 |

### Option A: section edits (recommended)

**Offline.** The pencil works on a note or journal day that is cached. The field says which copy it
is editing ("From cache, updated 2 hours ago"). Save keeps the change on the phone, and the section
shows the new text marked "waiting". A second edit, same section or another, updates the same
pending change; its `baseRev` and `baseText` do not move. Folding into one text is what avoids the
adjacent-lines conflict in section 2.

**Store.** Reuse the draft (`localStorage`), with a new "send when online" mark, separate from a
half-typed draft that only Save may release. A second store would need its own conflict, status and
screen code. [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) gives 5 MiB of `localStorage` per origin; a failed write already keeps the field
open with a warning (`editor/useSaveFlow.ts:466`), and offline it must also offer Copy.

**On reconnect.** One file at a time under a lock. **Pending edits go before queued journal
entries** (tested above). An under-topic entry that targets a heading the edit renamed then becomes
a new topic of the same name (`offline-queue` "Under-topic target is gone").

| Answer             | Device does                                                                   |
| ------------------ | ----------------------------------------------------------------------------- |
| 200                | Deletes the draft                                                             |
| 202                | Existing handling: committed on the server, push owed                         |
| 409                | Marks the draft with the conflict id; the existing view opens from the status |
| No answer          | Keeps it, tries at the next trigger with the same id                          |
| 404, 400, 403, 503 | Keeps it, shows the reason, offers **View text** and **Copy**                 |

The server already puts a `queueId` in a save's commit but does not look for it before writing, as
the journal route does (`api/src/git/repo.ts:1246`). Saves should check it, which closes the
"revert is undone" case. A changed draft needs a new id.

**Not in A:** add-under, move, delete, new notes, link picker offline (already off:
`journal/SectionEditor.tsx:268`).

### Option B: A plus task completion

The completion is applied to the file's pending text (or the cached text) with the same function
used online (`packages/org/src/tasks.ts:252`), so the `CLOSED:` time is the time you tapped.
Repeating tasks stay disabled (`packages/org/src/tasks.ts:276`).

Extra work beyond A:

- The Tasks list must overlay pending completions on the cached list.
- The cached list and the cached note can come from different commits. A heading not found at the
  same position and line is refused, as online (`tasks` "Complete a task").
- A conflict leaves a draft, where an online completion writes none (`sync-and-conflict` "A task
  completion is a note save"). That requirement would change.

Completion may be what you want most. It still belongs second, because it needs A's store, replay
and failure screens.

### Option C: full-note editing offline

Enable Edit on a cached note and let the pending change come from the full editor, which already
keeps a draft and sends nothing while offline (`editor/useSaveFlow.ts:589`). The code added over A
is moderate, and it avoids A's second-section problem. The risk is in what it allows: long sessions
over a stale copy, edits that span many sections, and larger hand merges on a phone. It also needs
a link picker that works from the cached index, or goes without one.

## 4. Failure cases (Option A)

| Case                               | What happens                                                                                                                                                       | Loss?                                                                          |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Same section edited in Emacs       | Nothing committed; conflict view with both                                                                                                                         | No. After PR 1, "Keep mine" replaces only the lines where the two collide      |
| Neighbouring lines edited in Emacs | Also a conflict, though the edits differ                                                                                                                           | No, but it will look surprising                                                |
| Note moved or renamed              | Merged into the file at its new path (`sync-and-conflict` "Saves made before a move")                                                                              | No                                                                             |
| Note deleted                       | Conflict if the server had not pulled; otherwise 404                                                                                                               | No after PR 1: route both to the deletion view (`sync/ConflictScreen.tsx:154`) |
| Heading removed or renamed         | The merge decides; overlap gives a conflict                                                                                                                        | No                                                                             |
| Two pending edits to one note      | One draft per file, so they are one text                                                                                                                           | No                                                                             |
| App closed with edits waiting      | Draft is written synchronously (`editor/drafts.ts:3`); sent on next open                                                                                           | No (not checked on an iPhone)                                                  |
| Service worker updated             | Drafts are not in the worker's cache. Reload is held only for unsent composer text, open sections and writes (`shell/AppFrame.tsx:563`)                            | No, if new builds still read `v: 1` drafts                                     |
| iOS evicts storage                 | Everything for the origin goes at once, drafts included ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)) | **Yes**                                                                        |
| Edit older than N days             | Never deleted by age; its age is shown                                                                                                                             | No                                                                             |
| Two tabs                           | Lock per send; a tab never replaces a draft it has not seen (`editor/useSaveFlow.ts:427`)                                                                          | No                                                                             |

### iOS and installed-app behaviour

| Claim                                                                                                              | Status                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Safari has no Background Sync, so sending happens only while the app is open                                       | Cited: [caniuse](https://caniuse.com/background-sync). The specs already assume it                                       |
| In Safari, script-written storage is deleted after seven days of browser use with no interaction with the site     | Cited: [WebKit, 2020](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/). Not checked on a device |
| Home Screen web apps count their own days of use, and WebKit does not expect their data to be deleted by that rule | Cited: same post. Not checked                                                                                            |
| Storage can also be evicted over quota or under storage pressure; persistent mode may exempt it                    | Cited: [WebKit, 2023](https://webkit.org/blog/14403/updates-to-storage-policy/). Not checked                             |
| WebKit grants `navigator.storage.persist()` by heuristics such as being opened from the Home Screen                | Cited: same post. Not checked. The app already asks on the first queued entry (`offline/queue.ts:353`)                   |

## 5. What "never lose text" needs

It cannot be absolute: until a change is sent, the phone holds the only copy. Eviction, clearing
site data or losing the phone loses it. The promise a build can keep is: **the app never discards
or overwrites your text unless you choose to, and every kept text can be read.** Settings should
show the persistence answer, and a Safari tab (not installed) should warn before the first offline
edit.

| Must be true                                                                    | Proof                                                          | Level                                       |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------- |
| A change is stored before the field closes; a failed write keeps the field open | Quota-error test                                               | Web unit                                    |
| A draft is removed only after 200, an already-applied answer, or your choice    | Every answer in the replay table, asserting storage after each | Web unit                                    |
| One pending change per file, base unchanged by later edits                      | Edit two sections offline, and the same file from two views    | Web component                               |
| Every merge case in section 2 ends as listed                                    | The throwaway cases rewritten as permanent tests               | API integration                             |
| "Keep mine" keeps unrelated changes                                             | Byte comparison of the committed file                          | API integration                             |
| A lost answer or a crash never applies a change twice or undoes a revert        | Drop the response, restart, replay                             | API and web                                 |
| Every refused change can be viewed and copied                                   | 404, 400, 403, 503 each                                        | Web component                               |
| Edits are sent before journal entries                                           | Recorded request order                                         | Web unit                                    |
| Waiting changes survive reload and a new version                                | Offline, edit, reload, swap worker, reconnect                  | Playwright (`apps/web/e2e/offline.spec.ts`) |
| Survives the real phone                                                         | Airplane mode, edit, kill the app, reopen, reconnect           | Your iPhone, by hand                        |

## 6. The first slice

**PR 1, safety net** (useful with no offline editing):

- View and copy any kept text from the Not synced screen.
- A save refused because the note is gone opens the existing deletion view.
- "Keep mine" merges with your side winning only where the two collide (the same or adjacent
  lines). With no common base, as after a move plus a rewrite, it still replaces the file, and the
  view should say so. `git merge-file --ours`
  does this (checked with plain git on a small invented file, not through the app). This changes
  `sync-and-conflict` "Keep mine", so it is your call.

**PR 2, offline section edit:** cached-base fields on the note view and Today, "waiting" text,
one pending change per file, automatic send before the journal queue, `queueId` check on saves.
Specs to change: `offline-queue` "Edit disabled offline" (and its Purpose), `note-editor` "Editing
requires a connection", `journal-today` "Edit a heading in place".

**Cost of being wrong.** If you rarely use it, about two PRs of work plus a permanent increase in
the code that can strand or mis-merge text; PR 1 still pays off. If "not now" is the wrong call,
you keep using "Add to today's journal instead" and fix notes later by hand.

## Open questions

1. **Change "Keep mine" so it keeps unrelated changes?** Recommended: yes, online and offline.
2. **Send automatically, or wait for a tap?** Recommended: automatically. Overlaps are refused by
   the merge, and a change left unsent is a change that can be lost.
3. **Hold back edits older than some age?** Recommended: no. Show the age. Holding one only keeps
   it on the phone longer.
4. **Allow offline edits in a plain Safari tab?** Recommended: yes, with a warning to install.
5. **Should task completion follow straight after A?** Recommended: decide after a few weeks of A.
