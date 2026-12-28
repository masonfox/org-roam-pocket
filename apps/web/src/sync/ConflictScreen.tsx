/**
 * The conflict view (batch 10, task 10.2; sync-and-conflict "Conflict view",
 * design D6): full screen, titled with the note, "This note changed in
 * <other side> while you were editing", "Changed section" and "Whole file",
 * and the actions Merge by hand, Keep mine and Keep <other side>.
 *
 * Which conflict (route `#/conflict/<id>`):
 * - a server record id: both versions from `GET /api/conflicts/:id`; "mine"
 *   is the device draft kept with that id when there is one (its exact
 *   bytes), else the record's.
 * - `note:<noteId>`: a conflict found on this device (C03, `local:<rev>`):
 *   mine is the draft, the other side the note as the server has it now.
 *
 * A device draft whose note is gone at HEAD (round 3, NA: the note's id is
 * not served and its path is absent) is shown as a deletion of that draft's
 * version, with no record: Restore mine at its path, or Accept deletion
 * (the draft discarded). The same holds for a draft naming a record the
 * server no longer has, so no draft is ever left on a route that cannot open.
 *
 * Every resolution is one `#pocket:` commit through `POST
 * /api/notes/:id/resolve` (the create path's machinery: fast-forward only,
 * never on the branch before the remote has it), against the other side's
 * commit: a newer remote change makes it a conflict again, never a merge.
 * "Keep <other side>" writes nothing: the draft is set aside in its own slot
 * (round 2, MA), hidden from the status, and goes with the server record when the 4-second
 * Undo has passed (`onKeepTheirs`); a reload meanwhile shows it again.
 */
import { useOnline } from '../api/useOnline';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ApiError, type ConflictRecord, type NotesApi } from '../api/client';
import { queryKeys } from '../api/queries';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { SegmentedControl } from '../components/SegmentedControl';
import { currentDevice } from '../editor/device';
import { lazyWithRetry } from '../loading/lazyWithRetry';
import { FocusSentinel, claimFocusSentinel } from '../loading/focusSentinel';
import { Placeholder, WaitStatus } from '../loading/Placeholder';
import { useWait } from '../loading/useWait';
import {
  defaultStorage,
  deleteDraftIf,
  hideDraft,
  readDraft,
  replaceDraftIf,
  setAside,
  type Draft,
} from '../editor/drafts';
import {
  changedSections,
  linesOf,
  markedSides,
  markerText,
  otherSideLabel,
  pushedLabel,
  savedLabel,
  type SideLine,
  yourSideLabel,
} from './conflict-text';
import { beginSave, beginWrite, queueSettled } from '../editor/pending-saves';
import { deviceDrafts } from './model';
import { syncKeys } from './useSync';
import { isNetworkError } from '../offline/cache';

/** A conflict's sides are read from the server only (review round 1, PC). */
export const CONFLICT_NEEDS_CONNECTION =
  'Comparing needs a connection. This conflict opens again when you are online.';

const mergeReadyRef: { current: () => void } = { current: () => undefined };
const mergeFailedRef: { current: () => void } = { current: () => undefined };
const MergeEditor = lazyWithRetry<import('./MergeEditor').MergeEditorProps>(
  () => import('./MergeEditor'),
  {
    message: 'Could not load the merge editor.',
    fallback: null,
    onReady: () => mergeReadyRef.current(),
    onError: () => mergeFailedRef.current(),
  },
);

/** What the view needs, from a server record or a device draft. */
/** Offline (batch 11): resolving waits for a connection; both versions stay. */
export const CONFLICT_OFFLINE = 'Resolving a conflict needs a connection. Both versions are kept.';

export interface ConflictData {
  /** The server record (null for a conflict found on this device). */
  recordId: string | null;
  noteId: string;
  /** The note's file (a discard names it, round 1 JE). */
  path: string;
  title: string;
  mine: string;
  theirs: string;
  theirsRev: string;
  theirsSubject: string;
  theirsTime: string;
  /** The device draft holding mine, if any (removed once resolved). */
  draft: Draft | null;
}

/**
 * A conflict whose note the other side deleted: a server record (round 1, JC),
 * reached by record id and stored path with no index node, or a device draft
 * whose note is gone at HEAD (round 3, NA; no record).
 */
export interface DeletedConflict {
  deleted: true;
  /** The server record, or null for a device draft's own deletion (NA). */
  recordId: string | null;
  path: string;
  title: string;
  mine: string;
  theirsRev: string;
  theirsSubject: string;
  theirsTime: string;
  /** The device draft holding mine, if any (removed once closed). */
  draft: Draft | null;
}

/** The note's title from its `#+title:` line, for a note no index has. */
function titleIn(text: string): string | null {
  const m = /^#\+title:[ \t]*(.*?)\r?$/im.exec(text);
  return m?.[1] ? m[1] : null;
}

type Mode = 'section' | 'file';

export interface ConflictScreenProps {
  api: NotesApi;
  /** `#/conflict/<id>`: a record id or `note:<noteId>`. */
  id: string;
  /** The device time (labels). */
  now: () => Date;
  /**
   * Resolved (Keep mine, Merge by hand, Restore mine): open the note; null
   * when there is no note to open (Accept deletion).
   */
  onResolved: (noteId: string | null) => void;
  /** Overtaken: the new conflict to show. */
  onConflictAgain: (routeId: string) => void;
  /** Keep <other side>: show the note and the 4-second Undo (see the shell). */
  onKeepTheirs: (k: KeptTheirs) => void;
  /** The shell's status after a resolution or a refusal. */
  onSettled: () => void;
}

/** What "Keep <other side>" hands the shell for its Undo. */
export interface KeptTheirs {
  routeId: string;
  recordId: string | null;
  noteId: string;
  /** What the record was shown as: a discard names it (round 1, JE). */
  path: string;
  theirsRev: string;
  label: string;
  /** The draft exactly as stored (hidden until the toast ends; shown again on Undo). */
  draft: Draft | null;
}

const notFound = (err: unknown) => err instanceof ApiError && err.status === 404;

/**
 * A conflict held only by a device draft: the draft against the note as the
 * server has it now, or, when the note is gone at HEAD, a deletion of the
 * draft's version at its path (round 3, NA). Null when neither can be read.
 */
async function deviceConflict(
  api: NotesApi,
  draft: Draft,
  recordId: string | null,
  signal: AbortSignal,
): Promise<ConflictData | DeletedConflict | null> {
  let note;
  try {
    note = await api.getNote(draft.noteId, signal);
  } catch (err) {
    if (!notFound(err) || !api.deletion) throw err;
    const gone = await api.deletion(draft.file, signal).catch((e: unknown) => {
      if (notFound(e)) return null;
      throw e;
    });
    if (!gone) return null;
    return {
      deleted: true,
      recordId: null,
      path: draft.file,
      title: titleIn(draft.text) ?? draft.file,
      mine: draft.text,
      theirsRev: gone.rev,
      theirsSubject: gone.subject,
      theirsTime: gone.time,
      draft,
    };
  }
  const last = api.lastChange ? await api.lastChange(draft.noteId, signal).catch(() => null) : null;
  return {
    recordId,
    noteId: draft.noteId,
    path: draft.file,
    title: note.title || draft.noteId,
    mine: draft.text,
    theirs: note.text,
    theirsRev: note.rev,
    theirsSubject: last?.subject ?? '',
    theirsTime: last?.time ?? '',
    draft,
  };
}

/** Loads a conflict by route id (see the module comment). */
function useConflict(api: NotesApi, id: string) {
  return useQuery({
    queryKey: syncKeys.conflict(id),
    gcTime: 0,
    staleTime: Infinity,
    queryFn: async ({ signal }): Promise<ConflictData | DeletedConflict | null> => {
      const storage = defaultStorage();
      if (id.startsWith('note:')) {
        const noteId = id.slice('note:'.length);
        // The note's own draft, or one set aside by Keep <other side> (MA).
        const own = readDraft(storage, noteId);
        const draft = own?.conflictId
          ? own
          : (deviceDrafts(storage as Storage | null).find(
              (d) => d.noteId === noteId && d.conflictId?.startsWith('local:'),
            ) ?? null);
        if (!draft?.conflictId) return null;
        const recordId = draft.conflictId.startsWith('local:') ? null : draft.conflictId;
        return deviceConflict(api, draft, recordId, signal);
      }
      if (!api.getConflict) return null;
      const drafts = deviceDrafts(storage as Storage | null);
      let record: ConflictRecord;
      try {
        record = await api.getConflict(id, signal);
      } catch (err) {
        // No record and no replacement (closed elsewhere, NA): a draft naming
        // it is still this device's own conflict, never a dead route.
        const named = notFound(err) ? drafts.find((d) => d.conflictId === id) : undefined;
        return named ? deviceConflict(api, named, null, signal) : null;
      }
      let draft = drafts.find((d) => d.conflictId === record.id) ?? null;
      const earlier = record.id !== id ? drafts.find((d) => d.conflictId === id) : undefined;
      if (!draft && earlier) {
        // The server led from the record this device names to the one that
        // replaced it (an overtaken resolution whose 409 never arrived, round
        // 2 MB). The same text moves to it; a different text is kept as this
        // device's own conflict with the note, so both versions stay; when the
        // note is deleted that conflict opens as its own deletion (round 3, NA).
        const same = earlier.text === record.mine;
        const next: Draft = {
          ...earlier,
          conflictId: same ? record.id : `local:${record.theirsRev}`,
        };
        if (replaceDraftIf(storage, earlier, next) && same) draft = next;
      }
      if (record.theirs === null || record.deleted === true) {
        // The other side deleted the note (round 1, JC), also after the
        // capture (round 2, MC: the server checks the path at HEAD).
        const mine = draft?.text ?? record.mine;
        return {
          deleted: true,
          recordId: record.id,
          path: record.path,
          title: record.title ?? titleIn(mine) ?? record.path,
          mine,
          theirsRev: record.theirsRev,
          theirsSubject: record.theirsSubject,
          theirsTime: record.theirsTime,
          draft,
        };
      }
      const noteId = record.noteId ?? draft?.noteId;
      if (!noteId) return null;
      return {
        recordId: record.id,
        noteId,
        path: record.path,
        title: record.title ?? record.path,
        mine: draft?.text ?? record.mine,
        theirs: record.theirs ?? '',
        theirsRev: record.theirsRev,
        theirsSubject: record.theirsSubject,
        theirsTime: record.theirsTime,
        draft,
      };
    },
  });
}

/** Lines shown as text (the line break is the layout's, never a drawn `\r`). */
function Lines({ lines, className = '' }: { lines: readonly string[]; className?: string }) {
  return (
    <pre
      className={`m-0 font-code fs-15 leading-relaxed whitespace-pre-wrap break-words ${className}`}
    >
      {lines.map((l) => l.replace(/\r?\n$/, '')).join('\n')}
    </pre>
  );
}

/**
 * A side's lines with a gutter (C36): a changed line has "+" in the gutter on
 * an accent tint, so the change never rests on colour alone.
 */
function SideLines({ lines }: { lines: readonly SideLine[] }) {
  return (
    <pre data-side-lines className="m-0 font-code fs-15 leading-relaxed text-ink">
      {lines.map((l, k) => (
        <span
          key={k}
          data-diff-line={l.changed ? 'changed' : 'same'}
          className={`-mx-3 flex gap-2 px-3 ${l.changed ? 'bg-accent/12' : ''}`}
        >
          <span data-gutter className="w-[1ch] shrink-0 text-accent select-none">
            {l.changed ? '+' : ' '}
          </span>
          <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">
            {l.text.replace(/\r?\n$/, '')}
          </span>
        </span>
      ))}
    </pre>
  );
}

/**
 * One side in a raised card (C36): a header row with the side's label (F2,
 * "Emacs · desktop") at the left and its time (24-hour) at the right, then
 * its lines.
 */
function Side({ label, time, lines }: { label: string; time?: string; lines: SideLine[] }) {
  return (
    <section
      data-side
      className="min-w-0 flex-1 rounded-lg border border-solid border-border bg-raised p-3"
    >
      <div data-side-header className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="type-ui m-0 font-semibold text-ink">{label}</h2>
        {time ? (
          <span data-side-time className="type-ui fs-13 text-muted">
            {time}
          </span>
        ) : null}
      </div>
      {lines.length > 0 ? (
        <SideLines lines={lines} />
      ) : (
        <p className="type-ui m-0 text-muted">(nothing here)</p>
      )}
    </section>
  );
}

const changed = (lines: readonly string[]): SideLine[] =>
  lines.map((text) => ({ text, changed: true }));
const unmarked = (lines: readonly string[]): SideLine[] =>
  lines.map((text) => ({ text, changed: false }));

/**
 * The action dock (C36): the primary action full width, then the secondary
 * ones half width each when they fit beside each other, else one per row.
 * Pinned above the tab bar on phones; in the flow at 1024px and above.
 */
function ActionDock({ children }: { children: ReactNode }) {
  return (
    <div
      data-action-dock
      className="sticky bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom))] z-10 mr-[calc(-1*max(var(--space-5),env(safe-area-inset-right)))] ml-[calc(-1*max(var(--space-5),env(safe-area-inset-left)))] mt-2 flex flex-wrap gap-2 border-0 border-t border-solid border-border bg-surface pr-[max(var(--space-5),env(safe-area-inset-right))] pl-[max(var(--space-5),env(safe-area-inset-left))] py-3 lg:static lg:z-auto [@media(max-height:500px)]:static lg:mx-0 lg:border-0 lg:bg-transparent lg:px-0"
    >
      {children}
    </div>
  );
}

/** A secondary action in the dock: half the row, or the whole row when its label needs it. */
const HALF = 'min-w-fit! flex-[1_1_calc(50%-var(--space-1))]';

export function ConflictScreen(props: ConflictScreenProps) {
  const { api, id } = props;
  const load = useConflict(api, id);
  const online = useOnline();
  const { refetch, status } = load;
  // Read again from the server once when the connection returns (PC); a
  // read that fails while online waits for Retry, never a loop (round 2, QE).
  const wasOnline = useRef(online);
  useEffect(() => {
    const back = online && !wasOnline.current;
    wasOnline.current = online;
    if (back && status === 'error') void refetch();
  }, [online, status, refetch]);
  // tasks.md 3.6: no action is offered before both versions have loaded
  // (unchanged: the pending branch below offers none); the wait clock only
  // governs how that time itself is shown.
  const wait = useWait(load.status === 'pending', `conflict:${id}`);
  // Claimed right before a Retry button unmounts (its success swaps in
  // DeletedView/ConflictView): otherwise focus falls to <body>
  // (loading-feedback spec). A persistent sibling of every branch below.
  const retrySentinel = useRef<HTMLSpanElement>(null);
  const retryAgain = () => {
    claimFocusSentinel(retrySentinel);
    void load.refetch();
  };
  let content: ReactNode;
  if (load.status === 'pending') {
    content = (
      <>
        {wait !== 'quiet' && <Placeholder variant="rows" />}
        <WaitStatus show={wait === 'status'} text="Loading conflict…" />
      </>
    );
  } else if (load.status === 'error' && isNetworkError(load.error)) {
    content = (
      <EmptyState
        message={CONFLICT_NEEDS_CONNECTION}
        action={<Button onClick={retryAgain}>Retry</Button>}
      />
    );
  } else if (load.status === 'error' || !load.data) {
    content = (
      <EmptyState
        message="This conflict is no longer open."
        detail="It was resolved, or the server no longer has it."
        action={<Button onClick={retryAgain}>Retry</Button>}
      />
    );
  } else if ('deleted' in load.data) {
    content = <DeletedView key={id} {...props} data={load.data} />;
  } else {
    content = <ConflictView key={id} {...props} data={load.data} />;
  }
  return (
    <>
      <FocusSentinel ref={retrySentinel} />
      {content}
    </>
  );
}

function ConflictView({
  api,
  id,
  data,
  now,
  onResolved,
  onConflictAgain,
  onKeepTheirs,
  onSettled,
}: ConflictScreenProps & { data: ConflictData }) {
  const queryClient = useQueryClient();
  const headingId = useId();
  const device = currentDevice();
  const mineLabel = yourSideLabel(device);
  const other = otherSideLabel(data.theirsSubject);
  const pushed = data.theirsTime ? pushedLabel(data.theirsTime, now()) : '';
  const saved = data.draft ? savedLabel(data.draft.updatedAt, now()) : '';
  const theirTime = pushed ? { time: pushed } : {};
  const mineTime = saved ? { time: saved } : {};
  const [mode, setMode] = useState<Mode>('section');
  const [merging, setMerging] = useState<string | null>(null);
  // tasks.md 3.6: both versions stay mounted while the merge editor's code
  // loads (the hunks/whole-file view below); the editor is pre-mounted
  // hidden so its chunk starts loading as soon as "Merge by hand" is chosen.
  const [mergeCodeReady, setMergeCodeReady] = useState(false);
  // A failed import never leaves the dock stuck on "Opening merge editor…":
  // the failure (message + Retry, built into lazyWithRetry) is revealed in
  // place of it, both versions stay, and Cancel returns to the choices.
  const [mergeCodeFailed, setMergeCodeFailed] = useState(false);
  // Reset during render (not in an effect) whenever merging starts afresh,
  // the same pattern NoteScreen uses for "another note" resets.
  const [readyFor, setReadyFor] = useState<string | null>(null);
  if (merging !== readyFor) {
    setReadyFor(merging);
    if (mergeCodeReady) setMergeCodeReady(false);
    if (mergeCodeFailed) setMergeCodeFailed(false);
  }
  useLayoutEffect(() => {
    mergeReadyRef.current = () => setMergeCodeReady(true);
    mergeFailedRef.current = () => setMergeCodeFailed(true);
  });
  const showMerge = merging !== null && mergeCodeReady;
  const mergeFailed = merging !== null && mergeCodeFailed;
  const cancelMerge = () => {
    setError(null);
    setMergeCodeFailed(false);
    setMerging(null);
  };
  const [busyState, setBusy] = useState(false);
  // Offline (batch 11): every action waits, nothing is half-sent.
  const online = useOnline();
  const busy = busyState || !online;
  const [error, setError] = useState<string | null>(null);
  const hunks = useMemo(() => changedSections(data.mine, data.theirs), [data]);
  const whole = useMemo(() => markedSides(data.mine, data.theirs), [data]);

  const resolve = async (text: string, kind: 'mine' | 'merged') => {
    if (!api.resolveNote || busy) return;
    setBusy(true);
    setError(null);
    // Out like a save of the note (round 1, JH): no pull meanwhile.
    const end = beginSave(data.noteId);
    try {
      const settled = queueSettled();
      if (settled) await settled;
      const res = await api.resolveNote(data.noteId, {
        text,
        theirsRev: data.theirsRev,
        kind,
        ...(data.recordId ? { conflictId: data.recordId } : {}),
        device,
      });
      const storage = defaultStorage();
      if (res.kind === 'resolved') {
        // Only the draft this view showed, exactly as stored (round 1, JA).
        if (data.draft) deleteDraftIf(storage, data.draft);
        queryClient.removeQueries({ queryKey: syncKeys.conflict(id) });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: syncKeys.conflicts }),
          queryClient.invalidateQueries({ queryKey: syncKeys.details }),
          queryClient.invalidateQueries({ queryKey: queryKeys.index }),
        ]);
        queryClient.removeQueries({ queryKey: queryKeys.note(data.noteId) });
        onSettled();
        onResolved(data.noteId);
        return;
      }
      if (res.kind === 'conflict') {
        // Overtaken by a newer remote change: the draft now belongs to the new
        // conflict, unless another writer replaced it meanwhile (round 1, JA).
        if (data.draft) {
          replaceDraftIf(storage, data.draft, { ...data.draft, text, conflictId: res.conflictId });
        }
        queryClient.removeQueries({ queryKey: syncKeys.conflict(id) });
        void queryClient.invalidateQueries({ queryKey: syncKeys.conflicts });
        onSettled();
        onConflictAgain(res.conflictId);
        return;
      }
      setError(
        res.kind === 'offline'
          ? 'No connection. Nothing was saved; both versions are kept.'
          : res.message,
      );
    } finally {
      end();
      setBusy(false);
    }
  };

  const keepTheirs = () => {
    // Only the draft this view showed, exactly as stored (round 1, JA): an
    // unrelated or newer draft of the same note is never touched.
    // Set aside in its own slot until the Undo window ends (round 2, MA):
    // typing in the note meanwhile cannot replace it, and a reload offers it
    // again through its conflict.
    const draft = data.draft && setAside(defaultStorage(), data.draft) ? data.draft : null;
    if (draft) hideDraft(draft);
    queryClient.removeQueries({ queryKey: queryKeys.note(data.noteId) });
    onKeepTheirs({
      routeId: id,
      recordId: data.recordId,
      noteId: data.noteId,
      path: data.path,
      theirsRev: data.theirsRev,
      label: other,
      draft,
    });
  };

  return (
    <article aria-labelledby={headingId} className="flex flex-col gap-4">
      {/* One mount throughout (tasks.md 3.6): pre-loaded hidden as soon as
          "Merge by hand" is chosen, shown once its code is ready, so both
          versions below stay until then and nothing remounts when they do. */}
      {merging !== null && (
        <div hidden={!(showMerge || mergeFailed)}>
          <MergeEditor
            title={data.title}
            initial={merging}
            busy={busyState}
            offline={!online}
            error={error}
            onDone={(text) => void resolve(text, 'merged')}
            onCancel={cancelMerge}
          />
        </div>
      )}
      {!showMerge && (
        <>
          {/* The headline names what happened; the note is named in the line
              under it (and by the back link, "‹ <note>", when opened from it). */}
          <header>
            <h1 id={headingId} className="type-display m-0 text-ink">
              This note changed in {other} while you were editing
            </h1>
            <p data-explanation className="type-body m-0 mt-2 text-muted">
              Both versions of “{data.title}” are kept. Nothing is committed until you choose.
            </p>
          </header>
          <SegmentedControl
            label="Show"
            options={[
              { value: 'section', label: 'Changed section' },
              { value: 'file', label: 'Whole file' },
            ]}
            value={mode}
            onChange={setMode}
          />
          {mode === 'section' ? (
            <div className="flex flex-col gap-6">
              {hunks.length === 0 && (
                <p className="type-ui m-0 text-muted">Both versions hold the same text.</p>
              )}
              {hunks.map((h, k) => (
                <div key={k} className="flex flex-col gap-2" data-hunk={k}>
                  {h.before.length > 0 && <Lines lines={h.before} className="text-muted" />}
                  <div className="flex flex-col gap-2 lg:flex-row">
                    <Side label={mineLabel} {...mineTime} lines={changed(h.mine)} />
                    <Side label={other} {...theirTime} lines={changed(h.theirs)} />
                  </div>
                  {h.after.length > 0 && <Lines lines={h.after} className="text-muted" />}
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-2 lg:flex-row">
              <Side label={mineLabel} {...mineTime} lines={whole.mine} />
              <Side label={other} {...theirTime} lines={whole.theirs} />
            </div>
          )}
          {!online && (
            <p data-why className="type-ui m-0 text-muted">
              {CONFLICT_OFFLINE}
            </p>
          )}
          {error && (
            <p role="alert" className="type-ui m-0 text-status-error">
              {error}
            </p>
          )}
          {/* Keep mine stays primary (C36, Mason's decision: a recorded exception
              to the design, which makes Merge by hand primary). */}
          <ActionDock>
            {merging !== null ? (
              mergeFailed ? (
                <Button variant="secondary" disabled={busy} onClick={cancelMerge}>
                  Cancel
                </Button>
              ) : (
                <>
                  <p role="status" className="type-ui m-0 text-muted">
                    Opening merge editor…
                  </p>
                  <Button variant="secondary" disabled={busy} onClick={cancelMerge}>
                    Cancel
                  </Button>
                </>
              )
            ) : (
              <>
                <Button
                  variant="primary"
                  size="large"
                  block
                  disabled={busy}
                  onClick={() => void resolve(data.mine, 'mine')}
                >
                  {busyState ? 'Saving…' : 'Keep mine'}
                </Button>
                <Button
                  variant="secondary"
                  disabled={busy}
                  className={HALF}
                  onClick={() => setMerging(markerText(data.mine, data.theirs, mineLabel, other))}
                >
                  Merge by hand
                </Button>
                <Button variant="secondary" disabled={busy} className={HALF} onClick={keepTheirs}>
                  Keep {other}
                </Button>
              </>
            )}
          </ActionDock>
        </>
      )}
    </article>
  );
}

/**
 * A conflict whose note the other side deleted (round 1, JC; open item 149):
 * mine is shown whole, with Restore mine (a create-style commit at the stored
 * path, rechecked on the server: anything there now is Conflict again) and
 * Accept deletion (mine discarded, after a confirmation).
 */
function DeletedView({
  api,
  id,
  data,
  now,
  onResolved,
  onConflictAgain,
  onSettled,
}: ConflictScreenProps & { data: DeletedConflict }) {
  const queryClient = useQueryClient();
  const headingId = useId();
  const device = currentDevice();
  const mineLabel = yourSideLabel(device);
  const other = otherSideLabel(data.theirsSubject);
  const pushed = data.theirsTime ? pushedLabel(data.theirsTime, now()) : '';
  const [busyState, setBusy] = useState(false);
  // Offline (batch 11): every action waits, nothing is half-sent.
  const online = useOnline();
  const busy = busyState || !online;
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** The record is closed: its draft (exactly the one shown) goes too. */
  const closed = async () => {
    if (data.draft) deleteDraftIf(defaultStorage(), data.draft);
    queryClient.removeQueries({ queryKey: syncKeys.conflict(id) });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: syncKeys.conflicts }),
      queryClient.invalidateQueries({ queryKey: syncKeys.details }),
      queryClient.invalidateQueries({ queryKey: queryKeys.index }),
    ]);
    onSettled();
  };

  const restore = async () => {
    if (!api.restoreConflict || !api.restorePath || busy) return;
    setBusy(true);
    setError(null);
    const end = beginWrite(data.recordId ? `conflict:${data.recordId}` : `restore:${data.path}`);
    try {
      const settled = queueSettled();
      if (settled) await settled;
      const body = { text: data.mine, theirsRev: data.theirsRev, device };
      // A device draft's own deletion has no record (round 3, NA): by path.
      const res = data.recordId
        ? await api.restoreConflict(data.recordId, body)
        : await api.restorePath({ ...body, path: data.path });
      if (res.kind === 'resolved') {
        await closed();
        onResolved(res.noteId ?? null);
        return;
      }
      if (res.kind === 'conflict') {
        if (data.draft) {
          replaceDraftIf(defaultStorage(), data.draft, {
            ...data.draft,
            conflictId: res.conflictId,
          });
        }
        queryClient.removeQueries({ queryKey: syncKeys.conflict(id) });
        void queryClient.invalidateQueries({ queryKey: syncKeys.conflicts });
        onSettled();
        onConflictAgain(res.conflictId);
        return;
      }
      setError(
        res.kind === 'offline'
          ? 'No connection. Nothing was saved; your version is kept.'
          : res.message,
      );
    } finally {
      end();
      setBusy(false);
    }
  };

  const acceptDeletion = async () => {
    if (!api.discardConflict || busy) return;
    setBusy(true);
    setError(null);
    const end = beginWrite(data.recordId ? `conflict:${data.recordId}` : `restore:${data.path}`);
    try {
      const settled = queueSettled();
      if (settled) await settled;
      // A device draft's own deletion (round 3, NA) has no record to drop:
      // only the draft goes, exactly as shown (`closed`).
      const res = data.recordId
        ? await api.discardConflict(data.recordId, {
            path: data.path,
            theirsRev: data.theirsRev,
          })
        : { ok: true as const };
      if (!res.ok) {
        setError(res.message);
        return;
      }
      await closed();
      onResolved(null);
    } finally {
      end();
      setBusy(false);
      setConfirming(false);
    }
  };

  return (
    <article aria-labelledby={headingId} className="flex flex-col gap-4">
      <header>
        <h1 id={headingId} className="type-display m-0 text-ink">
          This note was deleted in {other} while you were editing
        </h1>
        <p data-explanation className="type-body m-0 mt-2 text-muted">
          Your version of “{data.title}” is kept ({other}
          {pushed ? `, ${pushed}` : ''}). Nothing is committed until you choose.
        </p>
      </header>
      <Side
        label={mineLabel}
        {...(data.draft ? { time: savedLabel(data.draft.updatedAt, now()) } : {})}
        lines={unmarked(linesOf(data.mine))}
      />
      {!online && (
        <p data-why className="type-ui m-0 text-muted">
          {CONFLICT_OFFLINE}
        </p>
      )}
      {error && (
        <p role="alert" className="type-ui m-0 text-status-error">
          {error}
        </p>
      )}
      {confirming ? (
        <div role="group" aria-label="Accept deletion" className="flex flex-col gap-2">
          <p className="type-ui m-0 text-ink">
            Your version will be discarded and the note stays deleted.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" disabled={busy} onClick={() => void acceptDeletion()}>
              Discard mine
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={busy} onClick={() => void restore()}>
            {busyState ? 'Saving…' : 'Restore mine'}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => setConfirming(true)}>
            Accept deletion
          </Button>
        </div>
      )}
    </article>
  );
}
