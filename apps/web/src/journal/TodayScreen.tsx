/**
 * Task 9.2: Today (journal-today "Today screen", "Empty day", "Add a topic",
 * "Add under an existing topic", "Date picker and day stepping"). The app's
 * start screen (`#/`, `#/today`), or any day (`#/today/<YYYY-MM-DD>`).
 *
 * The day's file comes from the index (`dayNodeOf`: `journal/<date>.org`, else
 * the file whose ID is the date) and its text from the note query; the topics
 * are rendered by the read view (OrgBlocks). Writes go through
 * useJournalWrite; nothing is written until the user adds text. Mason's
 * decisions of 2026-12-16: a pencil on every heading edits that heading's
 * section in place (SectionEditor: the note's own save flow); a plus on every
 * heading opens a composer where its subtopic will land; the day header is a
 * compact stepper with a calendar button (DayNav); "Add to today…" is a
 * composer, pinned above the tab bar on phones and under the header from 1024 px.
 */
import {
  addDays,
  ancestry,
  dayNodeOf,
  dayOutline,
  headingHasOwnId,
  journalTitle,
  subtopicOf,
  underProblem,
  JOURNAL_PROBLEMS,
  type DayOutline,
  type Section,
  type TopicSite,
} from '@org-roam-pocket/org';
import { useQuery } from '@tanstack/react-query';
import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type SetStateAction,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type ComponentType,
  type RefObject,
} from 'react';
import { flushSync } from 'react-dom';
import { ApiError, type IndexSnapshot, type NotesApi } from '../api/client';
import { NotCachedError } from '../offline/cache';
import { noteQuery } from '../api/queries';
import { FocusSentinel, claimFocusSentinel } from '../loading/focusSentinel';
import { useOnline } from '../api/useOnline';
import type { NoteResponse } from '../api/client';
import type { Viewed } from '../read/recent';
import { dayViewKey, type PreviewMemory, type PreviewScroll } from '../api/preview-memory';
import { useLiveScroll, useRestoreScroll } from '../read/scroll-restore';
import {
  CHECKING_FOR_CHANGES,
  CHECK_FAILED,
  noPreviewReason,
  type ListableDraftStorage,
  type NotePreview,
} from '../read/preview-rules';
import { Button } from '../components/Button';
import { DeleteSubtreeConfirm } from '../components/DeleteSubtreeConfirm';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/icons';
import { RowAction, RowActions } from '../components/IconButton';
import { MoveBar } from '../components/MoveBar';
import { SectionActionsMenu } from '../components/SectionActionsMenu';
import { SectionMoveControls } from '../components/SectionMoveControls';
import { Placeholder, WaitStatus } from '../loading/Placeholder';
import { useWait } from '../loading/useWait';
import { ScreenRow, ShellStatus } from '../shell/chrome';
import { OrgBlocks, OrgProvider } from '../read/OrgView';
import type { NoteLookup } from '../read/lookup';
import type { Draft } from '../editor/drafts';
import { defaultStorage } from '../editor/drafts';
import { NOTE_STILL_SAVING, isSaving, useNoteSaving } from '../editor/pending-saves';
import { useSectionEdit } from './useSectionEdit';
import {
  useSectionActions,
  sectionActionsKeyDown,
  movePreview,
  movingPosition,
  OFFLINE_REASON,
  type SectionActions,
} from './useSectionActions';
import type { ToastRequest } from '../tasks/completion';
import type { StatusUpdate } from '../sync/status';
import type { ClaimStatus } from '../sync/status-owner';
import { useKeyboardOpen } from '../editor/keyboard';
import { useWide } from '../shell/wide';
import { useAutoGrow } from './auto-grow';
import { useDeviceDay, type Clock } from './clock';
import { DayNav, shortDay } from './DayNav';
import { QuickAdd, type QuickAddMode } from './QuickAdd';
import {
  COMPACT,
  ExpandButton,
  FullFrame,
  FullHeader,
  TIGHT_PRIMARY,
  TIGHT_QUIET,
} from './full-screen';
import {
  captureDay,
  fallbackName,
  journalRequestProblem,
  topicRequest,
  underRequest,
} from './requests';
import { useJournalWrite } from './useJournalWrite';
import {
  cardCanClear,
  cardCanEdit,
  cardMarker,
  cardReason,
  dayHasPendingAdd,
  newEntryId,
  queueEntryOf,
  QueueWriteError,
  requestOf,
  splitEntry,
  type JournalQueue,
  type QueueEntry,
  type QueueInput,
  type QueueState,
} from '../offline/queue';
import type { ComposerToolbarProps } from './ComposerToolbar';

/**
 * The composers' formatting toolbar (the editor's, on a textarea): its own
 * chunk, loaded the first time a composer is used on a touch device, else when
 * Today is shown. A chunk that cannot load leaves the composers without a
 * toolbar, never Today without them.
 */
const ComposerToolbar = lazy<ComponentType<ComposerToolbarProps>>(() =>
  import('./ComposerToolbar').catch(() => ({ default: NoToolbar })),
);

/**
 * In the toolbar's place: only the actions it was given (so a subtopic composer
 * is never without Add and Cancel), in Quick Add's column at the bar's own
 * height, so nothing moves when it arrives.
 */
function NoToolbar(props: { framed?: boolean | undefined; footer?: ReactNode }) {
  return props.framed ? (
    <div className="flex min-h-[53px] shrink-0 items-center justify-end border-0 border-t border-solid border-border bg-raised px-2">
      {props.footer}
    </div>
  ) : (
    (props.footer ?? null)
  );
}

/** A composer's toolbar, with its stand-in while the chunk loads. */
function ComposerToolbarSlot(props: ComposerToolbarProps) {
  return (
    <Suspense fallback={<NoToolbar framed={props.framed} footer={props.footer} />}>
      <ComposerToolbar {...props} />
    </Suspense>
  );
}

export const EMPTY_TODAY = 'Nothing written today yet';
/**
 * Offline on Today (batch 11, offline-queue "Offline with two queued items"):
 * the day is read from the device and new text is queued.
 */
export const TODAY_OFFLINE = 'Offline. Reading from cache; new journal text is queued.';
/** Offline, the pencils wait (offline-queue "Edit disabled offline"). */
export const TODAY_EDIT_OFFLINE = 'Editing needs a connection.';
/** Under a subtopic composer while offline: what Add does. */
/** Offline, a day this device has no copy of (batch 11). */
export const DAY_NOT_CACHED = 'This day is not available offline. Text added to it is queued.';
export const QUEUE_HINT = 'Offline: it is queued and added when the app is online.';
/** A day with a stored draft the section field cannot show (changes in several sections). */
export const DAY_DRAFT_ELSEWHERE =
  'This day has unsaved changes on this device in more than one place. Open it as a note to see them.';
/** A section whose save did not get through: its draft stays on this device. */
export const sectionUnsaved = (name: string) =>
  `“${name}” has unsaved changes on this device. Open the day as a note to see them.`;
/** A day whose stored draft is in conflict. */
export const DAY_DRAFT_CONFLICT =
  'This day has a draft in conflict on this device. Open it as a note to see it.';
/** While a section is open, adding waits (one edit of a note at a time). */
export const finishEditingFirst = (name: string) => `Finish editing “${name}” first.`;
export const EMPTY_DAY = 'Nothing written on this day yet';
/** The subtopic composer's name and placeholder. */
export const subtopicLabel = (name: string) => `New subtopic under ${name}`;
/** While a subtopic composer holds text, other edits of its day wait (one at a time). */
export const finishAddingFirst = (name: string) => `Finish adding under “${name}” first.`;
/** A subtopic whose heading can no longer be placed (renamed, moved or deleted elsewhere). */
export const headingChanged = (name: string) =>
  `The heading “${name}” changed elsewhere. Your text is kept.`;

export interface TodayScreenProps {
  api: NotesApi;
  /** A picked day (`#/today/<date>`), or null for the device's today. */
  date: string | null;
  clock: Clock;
  index: IndexSnapshot | null;
  indexError: boolean;
  onRetryIndex: () => void;
  lookup: NoteLookup;
  /** Notes opened on this device, newest first (the section field's link picker). */
  viewed?: readonly Viewed[];
  claimStatus?: ClaimStatus | undefined;
  /** Opens a note (the day as a note). */
  onOpen: (id: string) => void;
  /** "Open as note" is being followed: the day's note is to open in Edit. */
  onOpenAsNote?: (id: string) => void;
  /** Shows another day; null is Today. */
  onDay: (date: string | null) => void;
  /** Open the new-topic field at once (the New tab's journal shortcut), used once. */
  addOnOpen?: boolean;
  onAddOpened?: () => void;
  /** The composers' state, kept by the shell across day routes (else this screen's own). */
  drafts?: TodayDraftsState;
  /** The shell's sync status, told by the section field's save flow. */
  onStatus?: (status: StatusUpdate, message: string | null) => void;
  /** The shell's one toast host, reused for the delete/undo toast (section-actions). */
  showToast?: (t: ToastRequest) => void;
  /** The device's journal queue (batch 11): offline text goes there. */
  queue?: Pick<JournalQueue, 'add' | 'remove' | 'editRefused'>;
  queueState?: QueueState;
  /** An entry was queued while online (the shell flushes). */
  onQueued?: () => void;
  /**
   * The session's day previews (loading-continuity, design.md decision 1):
   * offered the server's answer on arrival, left with on unmount. Undefined
   * outside `createApp` (direct tests): no preview is ever shown then.
   */
  previewMemory?: PreviewMemory<NoteResponse> | undefined;
}

/**
 * A composer's send that has not settled, kept with its draft by the shell
 * (round 2, GE): a remounted composer stays read-only until it settles, and
 * the outcome clears only the draft instance it was sent from.
 */
export interface Sending {
  /** The draft instance sent (`gen` of the composer's draft). */
  gen: number;
  /** The text as submitted. */
  text: string;
  /** The day written to. */
  day: string;
  /** Where on that day: `topic` (a new topic), or the heading's ordinal and line. */
  target: string;
}

/**
 * The id a send went out with, and what it sent (review round 1, PG): the
 * same text to the same place goes again with the same id (a lost answer or
 * a refused queue write never makes it two entries); anything changed gets a
 * new one.
 */
export interface Attempt {
  id: string;
  /** The day, place and text sent. */
  key: string;
}

/** The id for sending `key`: the draft's last one when it sent exactly this, else a new one. */
export function attemptFor(last: Attempt | undefined, key: string): Attempt {
  return last?.key === key ? last : { id: newEntryId(), key };
}

/** The "Add to today…" composer: its text, and the day captured when it first held text. */
export interface TopicDraft {
  text: string;
  day: string | null;
  /** This draft instance (a new one each time the composer starts holding text). */
  gen: number;
  sending: Sending | null;
  attempt?: Attempt;
}

/** The open subtopic composer: under which heading, on which day and rev, and its text. */
export interface Under {
  day: string;
  site: TopicSite;
  /** `site`'s ancestry when the composer opened (design decision 8, review round 1 finding 5). */
  path: readonly string[];
  rev: string;
  name: string;
  text: string;
  /** This composer instance (each plus opens a new one). */
  gen: number;
  sending: Sending | null;
  attempt?: Attempt;
}

/**
 * Today's composers, kept across days (and the routes of days) until sent or
 * emptied: one subtopic composer per day, so what one day holds never blocks
 * another (round 2, GD).
 */
export interface TodayDrafts {
  topic: TopicDraft;
  unders: Readonly<Record<string, Under>>;
  /**
   * A section field's draft by note, held here when this device could not
   * store it and the field went away (round 3, HC): it opens again from it.
   */
  sections?: Readonly<Record<string, Draft>>;
}
export type TodayDraftsState = readonly [TodayDrafts, Dispatch<SetStateAction<TodayDrafts>>];
const NO_TOPIC: TopicDraft = { text: '', day: null, gen: 0, sending: null };
export const NO_TODAY_DRAFTS: TodayDrafts = { topic: NO_TOPIC, unders: {} };

/** A new composer draft instance number (unique for the page's life). */
let draftCount = 0;
export const newDraftGen = () => ++draftCount;

/**
 * The draft after its send `sent` settled (`written` or not): cleared when it
 * was written, back to editable when not, and left alone when it is no longer
 * the instance that was sent (round 2, GE).
 */
/**
 * design decision 2 (task 4.1, offline-queue "Wait for the server when the
 * device cannot store"): when the device refuses to store an entry, the
 * only safe moment to send it directly is while online and nothing else
 * waits — a direct send would otherwise overtake the entries ahead of it
 * (AC7, "Storage refused with entries waiting"). Otherwise the text stays
 * in the composer with the reason.
 */
export function fallbackAfterStoreFailure(
  online: boolean,
  waitingCount: number,
): 'direct' | 'keep' {
  return online && waitingCount === 0 ? 'direct' : 'keep';
}

/**
 * design decision 8 (task 4.5, offline-queue "Earlier add moves the
 * headings"; review round 1, finding 5: real path-based location, not line
 * with an ordinal fallback): where `target`'s heading now is. When
 * `target.path` is given (the lines of the headings it sat under when
 * captured) and exactly one current heading shares both its line and that
 * ancestry, that one is used — the only way two same-named headings under
 * different parents (e.g. two `** Notes`) are told apart after an earlier
 * add shifts ordinals. Otherwise (no path, or not unique — "a path that is
 * not unique falls back to today's behaviour", design decision 8) falls
 * back to the line-unique match, else the stale ordinal-and-line match,
 * same as before this task.
 */
export function locateTopicSite(
  heads: readonly TopicSite[],
  target: { ordinal: number; line: string; path?: readonly string[] },
): TopicSite | null {
  if (target.path) {
    const withPath = heads.filter(
      (h) =>
        h.line === target.line &&
        pathsEqual(ancestry(heads, h.ordinal), target.path as readonly string[]),
    );
    if (withPath.length === 1) return withPath[0] as TopicSite;
  }
  const byLine = heads.filter((h) => h.line === target.line);
  if (byLine.length === 1) return byLine[0] as TopicSite;
  return heads.find((h) => h.ordinal === target.ordinal && h.line === target.line) ?? null;
}

/** Array equality by value, in order (design decision 8's path comparison). */
function pathsEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

export function settleSend<D extends { gen: number; sending: Sending | null }>(
  draft: D | null,
  sent: Sending,
  written: boolean,
  cleared: D | null,
): D | null {
  if (draft?.gen !== sent.gen) return draft;
  return written ? cleared : { ...draft, sending: null };
}

/**
 * The composers' text (C12): the reading face, the placeholder in the UI face.
 * Its height follows its text (`.auto-grow`, `useAutoGrow`), never the focus.
 */
const FIELD_TEXT =
  'touch-field auto-grow resize-none font-reading fs-17 leading-[1.4] text-ink placeholder:font-ui placeholder:fs-15 placeholder:text-muted';
/**
 * The subtopic composer's field: bare text where the new heading will land (its
 * wrapper's left rule is the only chrome, as a section field), one row to six.
 */
const UNDER_TEXT = `${FIELD_TEXT} block min-h-11 max-h-[calc(6lh+16px)] w-full border-0 bg-transparent px-0 py-2 focus-visible:outline-none`;
/** The stranded subtopic's read-only field: two rows to six, boxed in its card. */
const UNDER_FIELD = `${FIELD_TEXT} min-h-[calc(2lh+22px)] max-h-[calc(6lh+22px)] w-full rounded-lg border border-solid border-border bg-raised px-4 py-2.5`;

/**
 * Enter sends, Shift+Enter is a new line, Escape leaves (not while composing
 * text). On touch (Mason's decision on Q119: a coarse pointer or an on-screen
 * keyboard, as the editor decides) Return is a new line and the Add button sends.
 * While the field's send is out (`submitting`) Escape does nothing (GE).
 */
function composerKeys(
  send: () => void,
  leave: (field: HTMLTextAreaElement) => void,
  touch: boolean,
  submitting: boolean,
) {
  return (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey && !touch) {
      e.preventDefault();
      send();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (!submitting) leave(e.currentTarget);
    }
  };
}

export function TodayScreen(props: TodayScreenProps) {
  const { api, date, clock, index, indexError, onRetryIndex, lookup, onOpen, onDay } = props;
  const deviceDay = useDeviceDay(clock);
  // The composers (kept by the shell, so stepping to another day's route keeps
  // them): "Add to today…" with its text and the day captured when it first
  // held text (D12), and the subtopic composer, open under one heading.
  const localDrafts = useState(NO_TODAY_DRAFTS);
  const [drafts, setDrafts] = props.drafts ?? localDrafts;
  const topic = drafts.topic;
  const topicText = topic.text;
  const topicDay = topic.day;
  const setTopic = (next: (t: TopicDraft) => TopicDraft) =>
    setDrafts((d) => ({ ...d, topic: next(d.topic) }));
  /** The subtopic composer of day `on`, changed by `next` (null closes it). */
  const setUnderOn = (on: string, next: (u: Under | null) => Under | null) =>
    setDrafts((d) => {
      const was = d.unders[on] ?? null;
      const now = next(was);
      if (now === was) return d;
      const others = Object.entries(d.unders).filter(([k]) => k !== on);
      return { ...d, unders: Object.fromEntries(now ? [...others, [on, now]] : others) };
    });
  /** The shell's copy of a section field's draft storage could not keep (HC). */
  const keepSection = (id: string, draft: Draft | null) =>
    setDrafts((d) => {
      const sections = d.sections ?? {};
      if (draft === null && !(id in sections)) return d;
      const rest = Object.fromEntries(Object.entries(sections).filter(([k]) => k !== id));
      return { ...d, sections: draft === null ? rest : { ...rest, [id]: draft } };
    });
  const online = useOnline();
  const section = useSectionEdit({
    api,
    online,
    onStatus: props.onStatus,
    unkeptDrafts: drafts.sections,
    keep: keepSection,
    beforeOpen: () => closeUnder(),
    toolbar: {
      index,
      indexError,
      onRetryIndex,
      viewed: props.viewed,
      claimStatus: props.claimStatus,
    },
  });
  const { editing } = section;
  const actions = useSectionActions({
    api,
    online,
    showToast: props.showToast ?? (() => undefined),
    onStatus: props.onStatus,
    onKept: section.noteKept,
  });
  // On the live Today the shown day is pinned while a composer or a section
  // field holds text: midnight never clears what is being written (round 1).
  // Only the shown day's subtopic counts: another day's keeps its own day (HD).
  const [shownDay, setShownDay] = useState(date ?? deviceDay);
  const held =
    topicText.trim() !== '' ||
    (drafts.unders[shownDay]?.text.trim() ?? '') !== '' ||
    editing !== null;
  const day = date ?? (held ? shownDay : deviceDay);
  const under = drafts.unders[day] ?? null;
  const underText = under?.text ?? '';
  // Read early: the day's preview (design 4) refuses one while this device
  // holds text for the day shown in the subtopic composer (Quick Add's own
  // text does not count, session-preview "Local text comes first").
  const underHeld = under !== null && underText.trim() !== '';
  const setUnder = (next: Under | null | ((u: Under | null) => Under | null)) =>
    setUnderOn(day, typeof next === 'function' ? next : () => next);
  const setUnderText = (text: string) =>
    setUnder((u) => (u && u.sending === null ? { ...u, text } : u));
  const isToday = day === deviceDay;
  /** The live Today held on a day that is no longer the device's. */
  const pinned = date === null && !isToday;
  /** The day an entry is captured on: the day shown when pinned, else D12's. */
  const captureTarget = () => (pinned ? day : captureDay(clock, date));
  const touch = useKeyboardOpen();
  const wide = useWide();
  /** Quick Add is the + button and its column; elsewhere the field under the header or pinned. */
  const floating = touch && !wide;
  const node = index ? dayNodeOf(index.nodes, day) : null;
  // Session preview (design.md decisions 1, 2 and 4; session-preview spec
  // "Preview matches exactly"): looked up by `day:<date>` from the day shown
  // on every render, and only used once `dayNodeOf(index)` names the same
  // note id a stored preview was taken for ("day's note changed or gone").
  // With no index yet (`node === null`) there is no preview at all.
  const dayPreviewBlocked =
    node === null ||
    noPreviewReason({
      noteId: node.id,
      file: node.file,
      storage: defaultStorage() as ListableDraftStorage | null,
      shellHeldDraft: !!drafts.sections?.[node.id],
      saving: isSaving(node.id),
      subtopicHeld: underHeld,
    }) !== null;
  // Checked once per day shown (the initializer here, and the `shownDay !==
  // day` block below): a day that has any reason to skip its preview never
  // flashes one, same as `NoteScreen`'s mount-scoped check.
  const [dayPreview, setDayPreview] = useState<{
    note: NotePreview;
    scroll: PreviewScroll | null;
  } | null>(() =>
    dayPreviewBlocked ? null : (props.previewMemory?.take(dayViewKey(day)) ?? null),
  );
  const note = useQuery({ ...noteQuery(api, node?.id ?? ''), enabled: node !== null });
  // The generation this day's cold GET started under (design 3): the read is
  // offered to the memory only if no write's window overlapped it. Reset
  // (render-phase, as `sectionsOf`-style state elsewhere in this file) the
  // moment a fresh node starts loading.
  const [previewStart, setPreviewStart] = useState<{ id: string; gen: number } | null>(null);
  if (node && previewStart?.id !== node.id) {
    setPreviewStart({ id: node.id, gen: props.previewMemory?.currentGeneration() ?? 0 });
  }
  // The index may rename or drop the day's note without `day` itself
  // changing: re-checked every render, so a mismatch drops the preview on
  // the very next render with no state to clear ("day's note changed or gone").
  const validDayPreview = dayPreview && node && dayPreview.note.id === node.id ? dayPreview : null;
  const dayNote = note.data ?? null;
  // Cold load (tasks.md 3.1): keyed by the day's node, so a step to another
  // day (a fresh key) starts its own clock rather than continuing this one.
  // A session preview takes this place instead (design 4): the first frame
  // shows the day's text.
  const coldLoading = validDayPreview === null && note.status === 'pending';
  const dayWait = useWait(coldLoading, `day:${node?.id ?? day}`);
  // A session preview is on screen but the verified copy has not arrived
  // (design 5, "Preview is read-only"): every note-writing control waits,
  // saying so, until the check settles. `dayNote` can hold a stale answer
  // alongside a later failed refetch (`note.status === 'error'`), so the
  // check is on the query's own status, not on whether data happens to be
  // present.
  const previewActive = validDayPreview !== null && note.status !== 'success';
  const checkFailed = previewActive && note.status === 'error';
  const checking = previewActive && !checkFailed;
  // Claimed right before the check-failed Retry button unmounts (success
  // removes it): otherwise focus falls to <body> (loading-feedback).
  const checkFailedSentinel = useRef<HTMLSpanElement>(null);
  // Shared by every queued card on this day: claimed right before a card's
  // own Cancel, Delete or a successful Save and send removes it (or, once
  // sent, the whole card) from the DOM. One sentinel for the list, not one
  // per card, because a card that is deleted or finishes sending is itself
  // the thing that unmounts — a sentinel nested inside it would vanish with
  // it and drop focus to <body> all the same.
  const queueSentinel = useRef<HTMLSpanElement>(null);
  // Defect fix (loading-feedback spec "Timing of a wait"): the controls and
  // the ambient status below keep their normal look for 200 ms, even though
  // they already refuse a tap the whole time (the `canEdit`/`canAdd` guards
  // further down, unaffected by this).
  const showChecking = useWait(previewActive, `${dayViewKey(day)}:check`) !== 'quiet';
  // Only a server GET's answer may become a preview (design 2); the
  // device's own copy (`fromCache`) is never offered.
  const previewMemory = props.previewMemory;
  useEffect(() => {
    if (!node || !dayNote || dayNote.fromCache) return;
    if (!previewStart || previewStart.id !== node.id) return;
    previewMemory?.offer(dayViewKey(day), dayNote, previewStart.gen);
  }, [dayNote, node, previewStart, day, previewMemory]);
  // Left (another day shown, or the screen closed) once per day. The live
  // ref (tasks.md 7.1, design 6), not a fresh read here: by the time this
  // runs on Back, WebKit may already have applied the next entry's own
  // position.
  const liveScroll = useLiveScroll();
  useEffect(
    () => () => previewMemory?.leave(dayViewKey(day), liveScroll.current),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [day, previewMemory],
  );
  // The server says the day's note does not exist (design 5 "404"): the
  // preview is dropped, never shown as a stand-in for a note that is really gone.
  useEffect(() => {
    if (!validDayPreview) return;
    const err = note.error;
    if (err instanceof ApiError && err.status === 404) {
      previewMemory?.drop(dayViewKey(day));
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the memory is outside React; this is the one place the 404 is known
      setDayPreview(null);
    }
  }, [note.error, validDayPreview, day, previewMemory]);
  // Back online while the day shows from the device: read the server's (PE).
  const { refetch: refetchDay } = note;
  const dayFromCache = note.data?.fromCache;
  useEffect(() => {
    if (online && dayFromCache) void refetchDay();
  }, [online, dayFromCache, refetchDay]);
  // A save of the day's note still out (this screen's field before a remount,
  // or the editor's): no field opens on it until it settles (round 2, GC).
  const daySaving = useNoteSaving(node?.id ?? null);
  const write = useJournalWrite(api, props.claimStatus);
  // Batch 11: offline, or while entries wait (captured order: nothing
  // overtakes them), new text goes to the queue.
  const queuedAll = props.queueState?.entries ?? [];
  // design decision 6 (task 4.4, offline-queue "Day edits wait for pending
  // adds"): the day's pencil, Move, Delete and editor wait while one of its
  // entries is being added (not yet failed or refused, online) or sent and
  // not yet shown — the same window a direct send always held them for.
  // Computed from the queue's mirror alone: never registers a write.
  const dayPendingAdd = dayHasPendingAdd(queuedAll, day, online);
  const whyId = useId();
  // A send out from either composer, this screen's or one before a remount
  // (the shell keeps it): every send waits for it (round 2, GE).
  const topicSending = topic.sending !== null;
  const underSending = under?.sending != null;
  const pending =
    write.state.kind === 'pending' ||
    topicSending ||
    Object.values(drafts.unders).some((u) => u.sending !== null);
  const [queueError, setQueueError] = useState<{ from: 'topic' | 'under'; message: string } | null>(
    null,
  );
  /**
   * design decision 2 (task 4.1): when the device cannot store an entry,
   * send it directly only while online and nothing else waits (a direct
   * send would otherwise overtake the entries ahead of it); otherwise the
   * text stays in the composer with the reason.
   */
  const noQueueMessage = 'This device cannot queue text. Nothing was added; your text is kept.';
  /** Stores `input` on the device; null once queued, else why not (the text stays). */
  const enqueue = async (input: QueueInput, from: 'topic' | 'under'): Promise<string | null> => {
    setQueueError(null);
    if (!props.queue) {
      setQueueError({ from, message: noQueueMessage });
      return noQueueMessage;
    }
    try {
      await props.queue.add(input);
    } catch (err) {
      const message =
        err instanceof QueueWriteError ? err.message : 'This device could not keep the text.';
      setQueueError({ from, message });
      return message;
    }
    if (navigator.onLine) props.onQueued?.();
    return null;
  };
  /**
   * design decision 1 (task 4.1): the one path every composer takes.
   * Stores `input` first, whatever the connection, so the composer frees
   * the moment the device has it (AC1) and the text is never only in
   * memory (AC7). Storage failing falls back to `request`'s direct send
   * only when online and nothing else waits (`fallbackAfterStoreFailure`);
   * otherwise the text stays, with the reason, same as a plain queue
   * refusal.
   */
  const storeOrSend = async (
    input: QueueInput,
    request: Parameters<typeof write.send>[0],
    from: 'topic' | 'under',
  ): Promise<boolean> => {
    const why = await enqueue(input, from);
    if (why === null) return true;
    if (fallbackAfterStoreFailure(online, queuedAll.length) === 'keep') return false;
    // The queue refused or is unavailable, nothing else waits, and the
    // device is online: send directly rather than lose the composer's work.
    setQueueError(null);
    return write.send(request, {
      offline: async () => {
        setQueueError({ from, message: why });
        return why;
      },
    });
  };
  const topicRef = useRef<HTMLTextAreaElement | null>(null);
  const underRef = useRef<HTMLTextAreaElement | null>(null);
  useAutoGrow(topicRef, topicText);
  useAutoGrow(underRef, underText);
  // Quick Add's view on a touch device, and where the page was before composing.
  const [quickMode, setQuickMode] = useState<QuickAddMode>('rest');
  const pageY = useRef(0);
  // The wide layout's toolbar (a touch device from 1024 px) is loaded once
  // Quick Add has had the focus; the subtopic field loads it as it opens.
  const [topicToolbar, setTopicToolbar] = useState(false);
  // Another layout (a rotation across 1024 px) starts at rest, with the draft kept.
  if (!floating && quickMode !== 'rest') setQuickMode('rest');
  // Which composer the last write came from (its message shows there).
  const [sentFrom, setSentFrom] = useState<'topic' | 'under' | null>(null);
  // Another day: the open section closes (its draft stays on this device,
  // unsent) and the next day's draft is looked at afresh. An empty subtopic
  // composer closes; one holding text keeps its day and heading, and shows
  // again on its day.
  if (shownDay !== day) {
    setShownDay(day);
    section.reset();
    actions.cancelMove();
    setDayPreview(dayPreviewBlocked ? null : (previewMemory?.take(dayViewKey(day)) ?? null));
  }
  // (The composers' state is the shell's: changed after rendering, not during it.)
  const emptyUnderElsewhere = Object.values(drafts.unders).some(
    (u) => u.day !== day && u.text.trim() === '',
  );
  useEffect(() => {
    if (!emptyUnderElsewhere) return;
    setDrafts((d) => {
      const unders = Object.fromEntries(
        Object.entries(d.unders).filter(([on, u]) => on === day || u.text.trim() !== ''),
      );
      return { ...d, unders };
    });
  }, [emptyUnderElsewhere, day, setDrafts]);
  // Each day's note, once loaded: a draft of it on this device (the editor's
  // or a section's, one key per note) opens again, as the editor reopens one.
  // A draft that changes one section opens in that section's field; any other
  // is left to the note view, and the pencils wait.
  const loaded = note.data;
  // What the day renders: under an open section field, the text it opened on (`pinned`).
  const shown = section.pinned(loaded);
  // The shown text read once per text (every keystroke in a composer re-renders the day).
  const loadedText = shown?.text;
  const outline = useMemo(
    () => (loadedText === undefined ? null : dayOutline(loadedText)),
    [loadedText],
  );
  // tasks.md 7.1: restored once the day's content (preview or verified) is
  // in the DOM (design 6); the New tab's add-a-topic shortcut focuses its
  // composer instead ("focus ... takes precedence").
  const dayScrollActive = !coldLoading && (validDayPreview !== null || note.status === 'success');
  useRestoreScroll(props.addOnOpen ? null : (validDayPreview?.scroll ?? null), dayScrollActive);
  section.restore(loaded, daySaving);
  const draftNotice = section.notice;
  const sectionHeld = section.held;
  const { showHeld } = section;
  const goDay = section.guarded(onDay);
  const open = section.guarded(onOpen);
  const blockedBy = editing
    ? finishEditingFirst(editing.name)
    : underHeld && under
      ? finishAddingFirst(under.name)
      : null;

  // The "Add to today…" composer.
  const topicEntry = subtopicOf(topicText);
  const topicProblemNow = underProblem(topicText, 1);
  const topicLabel = isToday ? 'New topic for today' : `New topic for ${journalTitle(day)}`;
  const topicPlaceholder = isToday ? 'Add to today…' : `Add to ${shortDay(day)}…`;
  const canSendTopic = !pending && editing === null && topicProblemNow === null;
  const submitTopic = async () => {
    if (!canSendTopic) return;
    const target = topicDay ?? captureTarget();
    const sent: Sending = { gen: topic.gen, text: topicText, day: target, target: 'topic' };
    // One id per entry: an online send that gets no answer is queued with it
    // (batch 11), and the same draft sent again keeps it (PG).
    const attempt = attemptFor(topic.attempt, JSON.stringify(['topic', target, topicText]));
    const id = attempt.id;
    const request = {
      ...topicRequest(target, topicEntry.heading, topicEntry.body ?? ''),
      queueId: id,
    };
    const input: QueueInput = { id, date: target, text: topicText };
    // What the server would always refuse is never sent or queued (PI).
    const tooLong = journalRequestProblem(requestOf(queueEntryOf(input)));
    if (tooLong) {
      setSentFrom('topic');
      setQueueError({ from: 'topic', message: tooLong });
      return;
    }
    // The field is read-only meanwhile (kept with the shell's draft); it
    // empties only if it is still the instance that was sent.
    setTopic((t) => (t.gen === sent.gen ? { ...t, sending: sent, attempt } : t));
    setSentFrom('topic');
    setQueueError(null);
    let written = false;
    try {
      written = await storeOrSend(input, request, 'topic');
    } finally {
      setTopic((t) => settleSend(t, sent, written, NO_TOPIC) ?? NO_TOPIC);
    }
    return written;
  };
  /** Typing into (or the toolbar changing) Quick Add's text. */
  const changeTopic = (text: string) => {
    // The day is captured when it first holds text, kept until sent or emptied.
    const at = captureTarget();
    setTopic((t) => {
      if (t.sending !== null) return t;
      // A new draft instance each time the composer starts holding text.
      const gen = t.text === '' ? newDraftGen() : t.gen;
      return {
        text,
        day: text === '' ? null : (t.day ?? at),
        gen,
        sending: null,
        // The last attempt stays with its draft instance (round 2, QG):
        // edited and undone, the same day and text send the same id;
        // attemptFor compares the final key.
        ...(gen === t.gen && t.attempt ? { attempt: t.attempt } : {}),
      };
    });
  };
  /** Focuses the composer in the same tap (iOS opens the keyboard only inside the gesture). */
  const focusTopic = () => {
    if (!floating) {
      topicRef.current?.focus();
      return;
    }
    if (quickMode === 'rest') pageY.current = window.scrollY;
    // Shown before it is focused, in the same tap.
    flushSync(() => setQuickMode((m) => (m === 'rest' ? 'place' : m)));
    topicRef.current?.focus({ preventScroll: true });
  };
  /**
   * Back to the day, on the + button. The text stays as a draft for the next
   * time. `ring`: a key closed it, so the focus shows; after a tap it would
   * only look like a stray outline.
   */
  const closeQuick = (ring = false) => {
    topicRef.current?.blur();
    flushSync(() => setQuickMode('rest'));
    const options: FocusOptions & { focusVisible: boolean } = {
      preventScroll: true,
      focusVisible: ring,
    };
    document.querySelector<HTMLElement>('[data-quick-add-open]')?.focus(options);
  };
  const addQuick = async () => {
    if (!(await submitTopic())) return;
    // The day just read is rendered first (its update is a timer away).
    await new Promise((done) => window.setTimeout(done, 0));
    if (!topicRef.current?.isConnected) return;
    closeQuick();
    // To the new entry, after the page's old position came back.
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' });
  };

  // The New tab's shortcut: focus the composer once on arrival.
  const [autoOpened, setAutoOpened] = useState(false);
  if (props.addOnOpen && !autoOpened) {
    setAutoOpened(true);
    props.onAddOpened?.();
  }
  // Focused once rendered (after a navigation, iOS may keep the keyboard closed).
  // An open subtopic composer has the bottom of a phone's screen: an empty one
  // closes first, one holding text is what gets the focus.
  const arrived = useRef(false);
  useEffect(() => {
    if (!autoOpened || arrived.current) return;
    if (under && underText.trim() === '' && !under.sending) {
      setUnderOn(day, () => null);
      return;
    }
    arrived.current = true;
    if (under) underRef.current?.focus();
    // Quick Add is shown before it is focused, which an effect cannot render
    // in its own step: just after it.
    else queueMicrotask(focusTopic);
  });

  // The subtopic composer.
  const closeUnder = () => {
    // Never while its send is out: the text and the form for its answer stay.
    if (under?.sending) return;
    setUnder(null);
    if (sentFrom === 'under') write.reset();
  };
  const openUnder = (site: TopicSite, rev: string, name: string) => {
    if (underHeld || draftNotice !== null) return;
    // The ancestry right now (design decision 8, review round 1 finding
    // 5): captured once, at open, so later relocation never disagrees with
    // where the composer itself thinks it is.
    const path = outline ? ancestry(outline.heads, site.ordinal) : [];
    flushSync(() => {
      if (sentFrom === 'under') write.reset();
      setUnder({ day, site, path, rev, name, text: '', gen: newDraftGen(), sending: null });
    });
    const field = underRef.current;
    field?.focus();
    field?.closest('form')?.scrollIntoView?.({ block: 'nearest' });
  };
  const underProblemNow = under ? underProblem(underText, under.site.level + 1) : null;
  const submitUnder = async () => {
    if (!under || pending || underProblemNow !== null) return;
    const from = under;
    const sent: Sending = {
      gen: from.gen,
      text: from.text,
      day: from.day,
      target: `${from.site.ordinal}:${from.site.line}`,
    };
    const attempt = attemptFor(
      from.attempt,
      JSON.stringify(['under', from.day, from.site.ordinal, from.site.line, from.rev, from.text]),
    );
    const id = attempt.id;
    const request = { ...underRequest(from.day, from.site, from.rev, from.text), queueId: id };
    const input: QueueInput = {
      id,
      date: from.day,
      text: from.text,
      under: {
        ordinal: from.site.ordinal,
        line: from.site.line,
        baseRev: from.rev,
        name: fallbackName(from.name, from.site.line),
        path: from.path,
      },
    };
    const tooLong = journalRequestProblem(requestOf(queueEntryOf(input)));
    if (tooLong) {
      setSentFrom('under');
      setQueueError({ from: 'under', message: tooLong });
      return;
    }
    // The field is read-only meanwhile (kept with the shell's draft); it
    // closes only if it is still the instance that was sent.
    setUnderOn(sent.day, (u) => (u?.gen === sent.gen ? { ...u, sending: sent, attempt } : u));
    setSentFrom('under');
    setQueueError(null);
    let written = false;
    try {
      written = await storeOrSend(input, request, 'under');
    } finally {
      setUnderOn(sent.day, (u) => settleSend(u, sent, written, null));
    }
  };
  // An empty field needs no message: Add is disabled until something is typed.
  const problemText = (p: ReturnType<typeof underProblem>) =>
    p && p !== 'empty-heading' && p !== 'empty-text' ? JOURNAL_PROBLEMS[p] : null;
  const writeError = (from: 'topic' | 'under') =>
    queueError?.from === from ? (
      <p role="alert" className="type-ui m-0 text-status-error">
        {queueError.message}
      </p>
    ) : write.state.kind === 'error' && sentFrom === from ? (
      <p role="alert" className="type-ui m-0 text-status-error">
        {write.state.message}
      </p>
    ) : null;

  // The shown day's queued entries (batch 11): subtopics under their heading
  // when this text has it where the entry saw it, everything else after the
  // day. Located by heading path (design decision 8, task 4.5): an earlier
  // add can shift a later entry's ordinal without changing its line.
  const queuedHere = queuedAll.filter((e) => e.date === day);
  const placedQueued = (site: TopicSite) =>
    queuedHere.filter((e) => {
      if (!e.under || outline === null) return false;
      const at = locateTopicSite(outline.heads, e.under);
      return at !== null && at.ordinal === site.ordinal && at.line === site.line;
    });
  const headingHere = (e: QueueEntry) =>
    e.under !== undefined &&
    outline !== null &&
    note.data?.id === node?.id &&
    locateTopicSite(outline.heads, e.under) !== null;
  const queuedAfter = queuedHere.filter((e) => !headingHere(e));

  /** What both composers' toolbars take besides their own field. */
  const toolbarProps = {
    api,
    claimStatus: props.claimStatus,
    noteId: node?.id ?? '',
    file: node?.file ?? '',
    index,
    indexError,
    onRetryIndex,
    viewed: props.viewed,
  };

  /**
   * The subtopic composer, where the new heading will land: one level deeper,
   * its stars in the margin. Add and Cancel are in the keyboard's bar on a
   * touch device, else under the field.
   */
  const underComposer = (site: TopicSite) => {
    if (
      !under ||
      under.day !== day ||
      under.site.ordinal !== site.ordinal ||
      under.site.line !== site.line
    )
      return null;
    const label = subtopicLabel(under.name);
    const shown = problemText(underProblemNow);
    const formId = `${whyId}-under-form`;
    // In full screen's header as Quick Add's; in the bar tighter, beside Full screen.
    const buttons = (full: boolean) => ({
      cancel: (
        <Button
          variant="quiet"
          className={!floating ? '' : full ? COMPACT : TIGHT_QUIET}
          onClick={closeUnder}
          disabled={pending}
        >
          Cancel
        </Button>
      ),
      add: (
        <Button
          type="submit"
          form={formId}
          variant="primary"
          className={!floating ? '' : full ? COMPACT : TIGHT_PRIMARY}
          disabled={pending || underProblemNow !== null}
        >
          {underSending ? 'Adding…' : 'Add'}
        </Button>
      ),
    });
    const view = (full: boolean, toggle: () => void) => {
      const { cancel, add } = buttons(full);
      const actions = (
        <div
          data-composer-actions
          className={`flex flex-wrap items-center justify-end ${floating ? 'gap-0' : 'gap-1'}`}
        >
          {floating && <ExpandButton full={full} backLabel="Back to the day" onClick={toggle} />}
          {!full && cancel}
          {!full && add}
        </div>
      );
      return (
        <>
          <FullHeader shown={full} cancel={cancel} title={label} primary={add} clip />
          {/* Without a touch keyboard the toolbar is above its field, as the
              editor's; its height is held so nothing moves when it loads. */}
          {!touch && (
            <div data-composer-toolbar className="mt-2 min-h-[53px] pl-(--org-indent)">
              <ComposerToolbarSlot
                field={underRef}
                text={underText}
                onText={setUnderText}
                readOnly={underSending}
                level={site.level + 1}
                shortcuts
                {...toolbarProps}
              />
            </div>
          )}
          <form
            id={formId}
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              void submitUnder();
            }}
            // 69px: the keyboard's bar (53px) and air under it.
            className={
              full
                ? 'flex min-h-0 flex-1 flex-col pt-3 pr-[max(var(--space-5),env(safe-area-inset-right))] pl-[max(var(--space-5),env(safe-area-inset-left))]'
                : 'mt-2 scroll-mb-[calc(var(--tabbar-height)+env(safe-area-inset-bottom)+69px)] pl-(--org-indent)'
            }
            data-journal-form="under"
            data-level={site.level + 1}
            aria-label={label}
          >
            <div
              className={`section-edit flex flex-col gap-2 ${full ? 'min-h-0 flex-1' : ''}`}
              style={{ '--section-level': site.level + 1 } as CSSProperties}
            >
              <div className={full ? 'relative flex min-h-0 flex-1 flex-col' : 'relative'}>
                <span
                  aria-hidden="true"
                  className={`org-stars ${floating ? 'composer-stars' : 'top-2'}`}
                  data-org="stars"
                  style={{ '--org-line': 'calc(17 * var(--type-unit) * 1.4)' } as CSSProperties}
                >
                  {'*'.repeat(site.level + 1)}
                </span>
                <textarea
                  ref={(el) => {
                    underRef.current = el;
                  }}
                  rows={1}
                  aria-label={label}
                  aria-describedby={pinned ? `${whyId}-under` : undefined}
                  placeholder={label}
                  enterKeyHint={touch ? 'enter' : 'send'}
                  readOnly={underSending}
                  aria-busy={underSending}
                  value={underText}
                  onChange={(e) => setUnderText(e.target.value)}
                  onKeyDown={composerKeys(
                    () => void submitUnder(),
                    closeUnder,
                    touch,
                    underSending,
                  )}
                  // Touch: the placeholder on the typed text's line, as Quick
                  // Add's, so its star sits the same.
                  className={`${UNDER_TEXT} ${
                    floating ? 'placeholder:leading-[calc(17*var(--type-unit)*1.4)]' : ''
                  } ${full ? 'h-full! max-h-none! min-h-0! flex-1 overflow-y-auto' : ''}`}
                />
              </div>
              {pinned && (
                <p id={`${whyId}-under`} className="type-ui m-0 fs-13 text-muted">
                  Adds to {journalTitle(under.day)}.
                </p>
              )}
              {shown && <p className="type-ui m-0 text-muted">{shown}</p>}
              {!online && <p className="type-ui m-0 text-muted">{QUEUE_HINT}</p>}
              {writeError('under')}
              {!touch && actions}
            </div>
          </form>
          {/* Outside the form: the tag prompt's own form must not submit this one. */}
          {touch && (
            <ComposerToolbarSlot
              field={underRef}
              text={underText}
              onText={setUnderText}
              readOnly={underSending}
              level={site.level + 1}
              footer={actions}
              framed={full}
              {...toolbarProps}
            />
          )}
        </>
      );
    };
    return (
      <FullFrame available={floating} label={label}>
        {view}
      </FullFrame>
    );
  };

  /**
   * design decision 8 (task 4.5): the open composer follows its heading when
   * an earlier add shifts its ordinal (`locateTopicSite`), rather than only
   * deciding whether it is stranded off the located ordinal below — a
   * composer rendered by `DayBody.composer(site)` for a literal site match
   * must actually hold the relocated one, or it would render under no
   * heading at all once the ordinal moves. In an effect, like every other
   * change to the shell's drafts in this file (not during render: `drafts`
   * is owned by the shell, a different component).
   */
  const relocatedUnder =
    under && under.day === day && outline !== null
      ? locateTopicSite(outline.heads, { ...under.site, path: under.path })
      : null;
  useEffect(() => {
    if (
      !relocatedUnder ||
      !under ||
      (relocatedUnder.ordinal === under.site.ordinal && relocatedUnder.line === under.site.line)
    ) {
      return;
    }
    setUnderOn(day, (u) => (u ? { ...u, site: relocatedUnder } : u));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setUnderOn is stable per render; only the located site matters
  }, [day, relocatedUnder]);

  /**
   * A subtopic whose heading this day's text no longer has where it was
   * (renamed, moved or deleted elsewhere): kept at the top of the day with its
   * text and Discard, never sent elsewhere on its own (round 2, GD). Located
   * by heading path (design decision 8, task 4.5), same as the cards above.
   */
  const placedUnder =
    under !== null &&
    outline !== null &&
    locateTopicSite(outline.heads, { ...under.site, path: under.path }) !== null;
  const stranded =
    under !== null &&
    underText.trim() !== '' &&
    index !== null &&
    (node === null || (outline !== null && note.data?.id === node.id && !placedUnder));
  const strandedComposer =
    stranded && under ? (
      <form
        data-journal-form="stranded"
        aria-label={subtopicLabel(under.name)}
        onSubmit={(e: FormEvent) => e.preventDefault()}
        className="mb-6 flex flex-col gap-2 rounded-lg border border-solid border-border bg-raised p-4"
      >
        <p role="status" className="type-ui m-0 text-ink">
          {headingChanged(under.name)}
        </p>
        <textarea
          readOnly
          rows={Math.min(Math.max(underText.split('\n').length, 2), 6)}
          aria-label={subtopicLabel(under.name)}
          value={underText}
          className={UNDER_FIELD}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="quiet" onClick={() => setUnder(null)}>
            Discard
          </Button>
        </div>
      </form>
    ) : null;

  let content: ReactNode;
  if (index === null) {
    content = indexError ? (
      <EmptyState
        message="Could not load the notes index."
        action={<Button onClick={onRetryIndex}>Retry</Button>}
      />
    ) : (
      <p role="status" className="type-ui text-muted">
        Loading…
      </p>
    );
  } else if (node === null) {
    content = (
      <EmptyState
        icon="note"
        message={isToday ? EMPTY_TODAY : EMPTY_DAY}
        action={
          <div className="flex flex-wrap gap-(--space-2)">
            <Button variant="primary" onClick={focusTopic} disabled={editing !== null}>
              Start a topic
            </Button>
            <Button onClick={() => goDay(addDays(day, -1))}>Open yesterday</Button>
          </div>
        }
      />
    );
  } else if (coldLoading) {
    // Cold load (tasks.md 3.1, design 9): the day header (h1, DayNav) above
    // stays, unaffected by this swap, so focus on it is never dropped.
    // Nothing for 200 ms, then a day-shaped placeholder, then the status.
    // A session preview takes this place instead (design 4): the first
    // frame shows the day's text (handled by the `else` branch below).
    content = (
      <>
        {dayWait !== 'quiet' && <Placeholder variant="day" />}
        <WaitStatus show={dayWait === 'status'} text="Loading…" />
      </>
    );
  } else if (!validDayPreview && note.status === 'error') {
    const restarting = note.error instanceof ApiError && note.error.code === 'restarting';
    // Offline, a day this device has no copy of (batch 11).
    const notCached = note.error instanceof NotCachedError;
    content = (
      <div data-day-error={note.error instanceof Error ? note.error.name : 'error'}>
        <EmptyState
          message={
            restarting
              ? 'The server is restarting. Try again in a moment.'
              : notCached
                ? DAY_NOT_CACHED
                : 'Could not load this day.'
          }
          action={<Button onClick={() => void note.refetch()}>Retry</Button>}
        />
      </div>
    );
  } else {
    // Either the verified day has arrived (`note.status === 'success'`,
    // which can coexist with a later failed refetch's stale `dayNote`), or
    // a session preview is shown while the check is pending or has failed
    // (design 4 and 5): `shown` and the verified copy are preferred, so
    // every write path above (`section.restore`, `section.open`,
    // `outline`) keeps using the verified copy alone; only this rendering
    // fallback reaches for the preview, and it carries no `rev` a write
    // could use (design 4, "structurally unable to become an edit base").
    const verifiedData = note.status === 'success' ? (dayNote ?? null) : null;
    const previewNote = validDayPreview?.note ?? null;
    // One of the two is non-null here by the branches above.
    const data: NotePreview = shown ?? verifiedData ?? (previewNote as NotePreview);
    // A preview alone carries no rev to use (design 4, "structurally unable
    // to become an edit base"): never fabricated, only read from verified
    // data; every control below that would need it (`canAdd`, `canEdit`) is
    // already disabled while only a preview is shown.
    const rev = (shown ?? verifiedData)?.rev ?? null;
    // The open section in this text (a restored draft names it in its own base).
    const placed =
      editing !== null &&
      outline !== null &&
      outline.sections.some(
        (x) => x.ordinal === editing.target.ordinal && x.line === editing.target.line,
      );
    // Adding works offline (queued, batch 11); editing a section needs a connection.
    // Never on a session preview alone (design 5, "Preview is read-only").
    const free = !pending && editing === null && !underHeld;
    const canAdd = free && draftNotice === null && !previewActive;
    const canEdit =
      online && free && draftNotice === null && !daySaving && !dayPendingAdd && !previewActive;
    // Defect fix: dimmed/disabled only once the 200 ms grace period has
    // passed, when the only reason the controls wait is the check itself.
    const addVisualDisabled = !canAdd && (!previewActive || showChecking);
    const editVisualDisabled = !canEdit && (!previewActive || showChecking || !online);
    content = (
      <>
        {editing && !placed && section.editor(null)}
        <DayBody
          outline={outline ?? dayOutline(data.text)}
          rev={rev}
          noteId={data.id}
          text={data.text}
          file={data.file}
          composer={(site) => (
            <>
              {placedQueued(site).map((e) => (
                <QueuedItem
                  key={e.id}
                  entry={e}
                  level={site.level + 1}
                  online={online}
                  sendingId={props.queueState?.sending ?? null}
                  queue={props.queue}
                  onQueued={props.onQueued}
                  sentinelRef={queueSentinel}
                />
              ))}
              {underComposer(site)}
            </>
          )}
          onAdd={openUnder}
          canAdd={canAdd}
          addDim={addVisualDisabled}
          onEdit={(sec, name) => section.open(loaded, sec, name)}
          canEdit={canEdit}
          editDim={editVisualDisabled}
          previewActive={previewActive}
          onCheckBlocked={() =>
            (props.showToast ?? (() => undefined))({
              message: checking ? CHECKING_FOR_CHANGES : CHECK_FAILED,
            })
          }
          editor={(x) => (placed ? section.editor(x) : null)}
          actions={actions}
          online={online}
        />
      </>
    );
  }

  /** The subtopic composer is on screen: on a phone its bar has the bottom of it. */
  const underShown = placedUnder && node !== null && note.data?.id === node.id;
  /** A section field or a subtopic composer, on a touch device. */
  const barOpen = touch && (editing !== null || underShown);
  /** Move mode's bar takes the same place. Nothing is being typed, so only the dock gives way. */
  const moveShown = actions.move !== null && actions.move.noteId === node?.id;
  const dockHidden = barOpen || (touch && moveShown);
  // A draft restored while composing (the day read again) takes the screen.
  if (dockHidden && quickMode !== 'rest') setQuickMode('rest');
  const topicHint =
    topicDay !== null && (topicDay !== day || pinned) ? `Adds to ${journalTitle(topicDay)}.` : null;
  const topicShown = problemText(topicProblemNow);
  const topicNotes = (
    <>
      {(topicShown || topicHint) && (
        <p className="type-ui m-0 fs-13 text-muted">{topicShown ?? topicHint}</p>
      )}
      {writeError('topic')}
    </>
  );
  const composer = (
    // A mouse or a touch device from 1024 px: under the day header, the width of
    // the content. A narrow window with a mouse: pinned just above the tab bar,
    // safe-area aware, under a 1px `--border` rule (C12). A touch device below
    // 1024 px has the + button instead (`QuickAdd`).
    <div
      data-composer-dock
      // While a section is edited, a subtopic typed or a heading moved, that
      // bar has the bottom of the screen.
      className={`fixed inset-x-0 bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom))] z-10 border-0 border-t border-solid border-border bg-surface pt-2 pr-[max(var(--space-4),env(safe-area-inset-right))] pb-2 pl-[max(var(--space-4),env(safe-area-inset-left))] lg:static lg:z-auto lg:mb-6 lg:border-0 lg:bg-transparent lg:p-0 ${
        dockHidden ? 'max-lg:invisible' : ''
      }`}
    >
      {/* Outside the form, as the subtopic composer's. While a section field is
          open this composer is disabled and only that field has a toolbar: the
          space stays, so nothing moves. */}
      {!touch && (
        <div data-composer-toolbar className="mx-auto mb-1.5 min-h-[53px] max-w-2xl lg:max-w-none">
          {editing === null && (
            <ComposerToolbarSlot
              field={topicRef}
              text={topicText}
              onText={changeTopic}
              readOnly={topicSending}
              shortcuts
              {...toolbarProps}
            />
          )}
        </div>
      )}
      <form
        data-composer
        aria-label={topicLabel}
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void submitTopic();
        }}
        className="mx-auto flex max-w-2xl flex-col gap-1.5 lg:max-w-none"
      >
        {topicNotes}
        {/* One pill, the same box resting and focused: only its border's colour changes. */}
        <div
          data-composer-field
          className="flex items-end rounded-[22px] border border-solid border-border bg-raised focus-within:border-accent has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:-outline-offset-1 has-[textarea:focus-visible]:outline-accent has-[textarea:focus-visible]:outline-solid"
        >
          <textarea
            ref={(el) => {
              topicRef.current = el;
            }}
            rows={1}
            aria-label={topicLabel}
            aria-describedby={online ? undefined : whyId}
            placeholder={topicPlaceholder}
            enterKeyHint={touch ? 'enter' : 'send'}
            disabled={editing !== null}
            readOnly={topicSending}
            aria-busy={topicSending}
            value={topicText}
            onChange={(e) => changeTopic(e.target.value)}
            onFocus={() => {
              if (touch) setTopicToolbar(true);
            }}
            onKeyDown={composerKeys(
              () => void submitTopic(),
              (field) => field.blur(),
              touch,
              topicSending,
            )}
            className={`${FIELD_TEXT} max-h-[calc(6lh+20px)] min-h-11 min-w-0 flex-1 border-0 bg-transparent py-2.5 pr-1 pl-4 focus-visible:outline-none`}
          />
          {/* Add (Mason, Q119): send, inside the field, lit once there is text.
              A 44px target around a 32px disc. */}
          <button
            type="submit"
            data-composer-add
            aria-label={
              topicSending ? 'Adding…' : isToday ? 'Add to today' : `Add to ${shortDay(day)}`
            }
            disabled={!canSendTopic}
            className="group inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-pill border-0 bg-transparent p-0 disabled:cursor-not-allowed"
          >
            <span className="inline-flex size-8 items-center justify-center rounded-pill bg-accent text-on-accent group-disabled:bg-sunken group-disabled:text-muted">
              <Icon name="send" size={18} />
            </span>
          </button>
        </div>
      </form>
    </div>
  );
  // A touch device: the keyboard's bar. Outside the form (the tag prompt's own
  // form must not submit it) and outside the dock.
  const composerToolbar = touch && !floating && topicToolbar && (
    <ComposerToolbarSlot
      field={topicRef}
      text={topicText}
      onText={changeTopic}
      readOnly={topicSending}
      restsOnTabBar
      {...toolbarProps}
    />
  );

  return (
    <OrgProvider
      lookup={lookup}
      // Links that need a sheet (a missing note) open the day as a note, where it works.
      actions={{
        onMissingRoam: () => node && open(node.id),
        onMissingId: () => node && open(node.id),
      }}
    >
      {/* A narrow window with a mouse: the pinned composer is taller by its
          toolbar (53px and 6px under it), so the day ends that much higher. */}
      <div data-today={day} className={touch ? undefined : 'max-lg:pb-[59px]'}>
        <QuickAdd
          active={floating}
          hidden={dockHidden}
          mode={quickMode}
          onMode={setQuickMode}
          pageYRef={pageY}
          fieldRef={topicRef}
          text={topicText}
          onText={changeTopic}
          onKeyDown={(e) =>
            composerKeys(
              () => void addQuick(),
              () => closeQuick(true),
              touch,
              topicSending,
            )(e)
          }
          sending={topicSending}
          canSend={canSendTopic}
          blocked={editing !== null || underHeld}
          label={topicLabel}
          placeholder={topicPlaceholder}
          dayName={shortDay(day)}
          openLabel={isToday ? 'Add to today' : `Add to ${shortDay(day)}`}
          notes={
            <>
              {topicNotes}
              {!online && <p className="type-ui m-0 fs-13 text-muted">{QUEUE_HINT}</p>}
            </>
          }
          toolbar={(end) => (
            <ComposerToolbarSlot
              field={topicRef}
              text={topicText}
              onText={changeTopic}
              readOnly={topicSending}
              footer={end}
              framed
              {...toolbarProps}
            />
          )}
          onOpen={focusTopic}
          onCancel={() => closeQuick()}
          onAdd={() => void addQuick()}
        >
          {/* The day header, the same at every width (Mason, 2026-12-16): the
              kicker, the title (never wrapping for a control), one compact row.
              The kicker is the page's h1 and, below 1024px, the screen's header
              row with the sync status at its right (no title bar, C01). */}
          <ScreenRow className="lg:min-h-0">
            <h1 className="type-label m-0 text-muted uppercase">{isToday ? 'Today' : 'Journal'}</h1>
            <ShellStatus />
          </ScreenRow>
          <p data-day-title className="type-display mt-1 mb-3 text-ink">
            {journalTitle(day)}
          </p>
          <DayNav
            day={day}
            isToday={isToday}
            onDay={goDay}
            noteHref={node ? `#/note/${encodeURIComponent(node.id)}` : null}
            held={sectionHeld}
            onHeld={showHeld}
            onOpenNote={() => node && props.onOpenAsNote?.(node.id)}
          />
          {!floating && composer}
          {composerToolbar}
          {!online && (
            <p id={whyId} data-why data-offline className="type-ui -mt-2 mb-6 text-muted">
              {TODAY_OFFLINE}
              {node && <span className="block">{TODAY_EDIT_OFFLINE}</span>}
            </p>
          )}
          {blockedBy && (
            <p
              data-why
              // On a phone nothing may push the open field down, and the composer is out of sight.
              className={`type-ui -mt-2 mb-6 text-muted ${barOpen ? 'max-lg:hidden' : ''}`}
            >
              {blockedBy}
            </p>
          )}
          {(daySaving || dayPendingAdd) && !editing && !actions.move && node && (
            <p role="status" className="type-ui -mt-2 mb-6 text-muted">
              {NOTE_STILL_SAVING}
            </p>
          )}
          {draftNotice && node && (
            <p role="status" className="type-ui -mt-2 mb-6 text-muted">
              {draftNotice.kind === 'conflict'
                ? DAY_DRAFT_CONFLICT
                : draftNotice.kind === 'unsaved'
                  ? sectionUnsaved(draftNotice.name)
                  : DAY_DRAFT_ELSEWHERE}
            </p>
          )}
          {/* Session preview (design 4 and 5): shown instead while the
              server has not yet answered the check, or it failed. Defect
              fix: waits the same 200 ms grace period as the controls below. */}
          {checking && showChecking && (
            <p role="status" data-day-checking className="type-ui -mt-2 mb-6 text-muted">
              {CHECKING_FOR_CHANGES}
            </p>
          )}
          <FocusSentinel ref={checkFailedSentinel} />
          {checkFailed && showChecking && (
            <p
              role="status"
              data-day-check-failed
              className="type-ui -mt-2 mb-6 flex items-center gap-2 text-muted"
            >
              {CHECK_FAILED}
              <Button
                variant="quiet"
                onClick={() => {
                  claimFocusSentinel(checkFailedSentinel);
                  void note.refetch();
                }}
              >
                Retry
              </Button>
            </p>
          )}
          {strandedComposer}
          {content}
          <FocusSentinel ref={queueSentinel} />
          {queuedAfter.length > 0 && (
            <section aria-label="Queued for this day" data-queued-list className="org-body mt-6">
              {queuedAfter.map((e) => (
                <QueuedItem
                  key={e.id}
                  entry={e}
                  level={1}
                  online={online}
                  sendingId={props.queueState?.sending ?? null}
                  queue={props.queue}
                  onQueued={props.onQueued}
                  sentinelRef={queueSentinel}
                />
              ))}
            </section>
          )}
          {actions.confirm && node && actions.confirm.noteId === node.id && (
            <DeleteSubtreeConfirm
              name={actions.confirm.name}
              ownNote={actions.confirm.ownNote}
              descendantNoteCount={actions.confirm.descendantNoteCount}
              subtopics={actions.confirm.subtopics}
              linking={actions.confirm.linking}
              fetchFailed={actions.confirm.fetchFailed}
              busy={actions.busyDelete}
              onCancel={actions.cancelDelete}
              onConfirm={() => void actions.confirmDelete()}
            />
          )}
        </QuickAdd>
      </div>
    </OrgProvider>
  );
}

/**
 * A queued entry shown in the day (batch 11, offline-queue "Queue a topic",
 * "Queue under an existing topic"): its heading at the level it will have,
 * its text, and the marker (`cardMarker`, design decision 9). Not part of
 * the day's text until it is added.
 *
 * C16 (offline-queue "Queued entry card"): each entry is a card with the
 * card radius closest to 12px (`--radius-md`). The top row holds the title
 * in the reading face at its heading's size, and the marker at the right
 * (above the title when both do not fit on one line: the row wraps in
 * reverse), so the card never relies on colour alone. The stars sit in the
 * row before the title (the card's border leaves no margin for them).
 * Dashed `--status-queued` while sending, queued, or not sent yet; dashed
 * `--status-error` once refused (task 4.2, design decision 9).
 *
 * Text buttons sit under the body, left-aligned, at least 44px (task 4.2,
 * design "buttons on the card"): a refused entry offers Edit, Copy and
 * Delete (Delete in `--status-error`); a may-clear or server-wide one
 * offers Copy and Delete only (its outcome is uncertain, so it is never
 * editable, design decision 4). A waiting, sending or sent entry offers
 * neither (nothing to recover yet).
 */
function QueuedItem({
  entry,
  level,
  online,
  sendingId,
  queue,
  onQueued,
  sentinelRef,
}: {
  entry: QueueEntry;
  level: number;
  online?: boolean | undefined;
  sendingId?: string | null | undefined;
  queue?: Pick<JournalQueue, 'remove' | 'editRefused'> | undefined;
  onQueued?: (() => void) | undefined;
  /** The day's shared sentinel (claimed, never rendered, here): this card
   * itself is what unmounts on Cancel/Delete/a successful send, so its own
   * nested sentinel would vanish with it. */
  sentinelRef: RefObject<HTMLSpanElement | null>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const editFieldRef = useRef<HTMLTextAreaElement | null>(null);
  // Focus moves with the field: the Edit button that opened it is gone
  // (the whole card re-renders into the editing variant), so without this
  // the browser would otherwise drop focus to <body>.
  useEffect(() => {
    if (editing) editFieldRef.current?.focus();
  }, [editing]);
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { heading, body } = splitEntry(entry.text);
  const size = level === 1 ? 'text-org-h1' : level === 2 ? 'text-org-h2' : 'text-org-h3';
  // Like the day's own headings: levels 1 and 2 are 600, level 3 and below 400 italic.
  const weight = level <= 2 ? 'font-semibold' : 'font-normal italic';
  const reason = cardReason(entry);
  const canEdit = cardCanEdit(entry);
  const canClear = cardCanClear(entry);
  const errorBorder = entry.refused !== undefined;
  const startEdit = () => {
    setDraft(entry.text);
    setEditing(true);
  };
  const saveEdit = async () => {
    if (!queue?.editRefused || draft.trim() === '') return;
    setBusy(true);
    const res = await queue.editRefused(entry.id, draft);
    setBusy(false);
    if (res === 'updated') {
      claimFocusSentinel(sentinelRef);
      setEditing(false);
      if (navigator.onLine) onQueued?.();
    } else {
      setMessage('This device could not keep the edit. It is still here; nothing was sent.');
    }
  };
  const copy = () => {
    void navigator.clipboard?.writeText(entry.text).catch(() => undefined);
  };
  const remove = async () => {
    if (!queue?.remove) return;
    setBusy(true);
    const res = await queue.remove(entry.id);
    setBusy(false);
    setAsking(false);
    if (res !== 'removed') {
      setMessage(
        res === 'sending' || res === 'sent'
          ? QUEUE_SENT_LOCKED_SHORT
          : 'This device could not delete the entry. It is still queued.',
      );
    }
  };
  if (editing) {
    const { heading: draftHeading } = splitEntry(draft);
    return (
      <div
        data-queued={entry.id}
        data-level={level}
        data-editing
        className={`mt-3 flex flex-col gap-2 rounded-md border border-dashed border-accent px-4 py-3 type-body ${
          level > 1 ? 'ml-(--org-indent)' : ''
        }`}
      >
        <div className="flex flex-wrap-reverse items-baseline justify-end gap-x-3 gap-y-1">
          <span className="type-ui ml-auto min-w-0 fs-13 wrap-anywhere text-status-queued">
            {cardMarker(entry, sendingId ?? null, online ?? true)}
          </span>
        </div>
        {reason && (
          <p data-queued-reason className="type-ui m-0 text-status-error">
            {reason}
          </p>
        )}
        <textarea
          ref={editFieldRef}
          aria-label={`Edit “${draftHeading || heading}”`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={Math.min(Math.max(draft.split('\n').length, 2), 8)}
          className="touch-field auto-grow w-full resize-none rounded-md border border-solid border-accent bg-raised px-3 py-2 font-reading fs-17 leading-[1.4] text-ink"
        />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            variant="quiet"
            onClick={() => {
              claimFocusSentinel(sentinelRef);
              setEditing(false);
            }}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={busy || draft.trim() === ''}
            onClick={() => void saveEdit()}
          >
            Save and send
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div
      data-queued={entry.id}
      data-level={level}
      className={`mt-3 flex flex-col gap-1 rounded-md border border-dashed px-4 py-3 type-body ${
        errorBorder ? 'border-status-error' : 'border-status-queued'
      } ${level > 1 ? 'ml-(--org-indent)' : ''}`}
    >
      <div data-queued-top className="flex flex-wrap-reverse items-baseline gap-x-3 gap-y-1">
        <p
          data-queued-title
          className={`m-0 min-w-0 font-reading ${weight} break-words text-ink ${size}`}
        >
          <span
            aria-hidden="true"
            className="mr-2 font-code fs-13 font-normal text-org-star"
            data-org="stars"
          >
            {'*'.repeat(level)}
          </span>
          {heading}
        </p>
        <span
          data-queued-marker
          className={`type-ui ml-auto min-w-0 fs-13 wrap-anywhere ${
            errorBorder ? 'text-status-error' : 'text-status-queued'
          }`}
        >
          {cardMarker(entry, sendingId ?? null, online ?? true)}
        </span>
      </div>
      {body.trim() !== '' && <p className="m-0 whitespace-pre-wrap break-words text-ink">{body}</p>}
      {reason && (
        <p data-queued-reason className="type-ui m-0 text-status-error">
          {reason}
        </p>
      )}
      {message && (
        <p role="status" className="type-ui m-0 text-ink">
          {message}
        </p>
      )}
      {canClear &&
        (asking ? (
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span className="type-ui text-ink">Delete this text? It cannot be undone.</span>
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => {
                claimFocusSentinel(sentinelRef);
                void remove();
              }}
            >
              Delete this text
            </Button>
            <Button
              variant="quiet"
              onClick={() => {
                claimFocusSentinel(sentinelRef);
                setAsking(false);
              }}
            >
              Keep
            </Button>
          </div>
        ) : (
          <div className="-ml-4 mt-1 flex flex-wrap items-center gap-1">
            {canEdit && (
              <Button variant="quiet" onClick={startEdit}>
                Edit
              </Button>
            )}
            <Button variant="quiet" onClick={copy}>
              Copy
            </Button>
            <Button
              variant="quiet"
              className="text-status-error"
              onClick={() => {
                setMessage(null);
                setAsking(true);
              }}
            >
              Delete
            </Button>
          </div>
        ))}
    </div>
  );
}
/** `remove`'s locked-entry messages, shortened for the card (the queue screen keeps the long form). */
const QUEUE_SENT_LOCKED_SHORT = 'This entry has already been added or is being sent.';

/**
 * Quiet controls on the day (Mason, 2026-12-16; redesign 2026-12-20): ghost
 * icons (`RowActions`), muted, never accent, always shown, pinned in a fixed
 * right-hand column of every entry row: the pencil, then add-child (an indent
 * arrow, not a plus). Two real 44 by 44 px buttons with a gap, so a tap on one
 * never reaches the other and a title never runs under them. When another
 * edit is open both are disabled and the column dims; offline only the pencil
 * is. The row layout, the stars and the nesting indent are the note view's
 * (`.org-heading-row` and `.org-section` in app.css); Today restyles none of them.
 */

/**
 * The day's text in the read view's nested sections: every heading with a
 * quiet pencil (its section edited in place, or the open field instead) and a
 * quiet plus (a subtopic, its composer at the end of the heading's subtree).
 */
function DayBody({
  outline,
  rev,
  noteId,
  text,
  file,
  composer,
  onAdd,
  canAdd,
  addDim,
  onEdit,
  canEdit,
  editDim,
  previewActive,
  onCheckBlocked,
  editor,
  actions,
  online,
}: {
  /** The day's text read once (`dayOutline`, memoized by the screen). */
  outline: DayOutline;
  /**
   * Null while only a session preview is shown (design 4): no control here
   * that would need it as a write base can be reached then, since `canAdd`
   * and `canEdit` are false whenever this is null.
   */
  rev: string | null;
  noteId: string;
  /** The day's raw text (`siblingPosition`, `requestDelete` and `step` need bytes, not the parse). */
  text: string;
  /** The day note's file, relative to the notes root (for the kept draft, if any). */
  file: string;
  /** The subtopic composer at the end of this heading's subtree, or null. */
  composer: (site: TopicSite) => ReactNode;
  onAdd: (site: TopicSite, rev: string, name: string) => void;
  canAdd: boolean;
  /** Visually dimmed/disabled (session preview, defect fix): may lag `!canAdd` by 200 ms. */
  addDim: boolean;
  onEdit: (section: Section, name: string) => void;
  canEdit: boolean;
  /** Visually dimmed/disabled (session preview, defect fix): may lag `!canEdit` by 200 ms. */
  editDim: boolean;
  /** A session preview is shown and the server has not verified it yet (design 5). */
  previewActive: boolean;
  /** A control was used while only a session preview is shown (design 5). */
  onCheckBlocked: () => void;
  /** The open section field in place of this section, or null. */
  editor: (section: Section) => ReactNode;
  actions: SectionActions;
  online: boolean;
}) {
  const move = actions.move?.noteId === noteId ? actions.move : null;
  // Move mode shows the moved order: the same text Done will save.
  const preview = useMemo(() => (move ? movePreview(move) : null), [move]);
  const shown = useMemo(() => (preview ? dayOutline(preview.text) : outline), [preview, outline]);
  const { doc, heads, sections, names } = shown;
  // Heading blocks and journal headings are the same lines, in the same order.
  const byLine = new Map(heads.map((h) => [h.lineNo, h]));
  const siteOf = (from: number) => byLine.get(from);
  // The heading moving now, by its place in the shown order (two can share a line).
  const movingIx = move ? move.current.ordinal : -1;
  const movingHead = heads[movingIx] ?? null;
  const highlightEnd = (() => {
    if (!movingHead) return -1;
    for (let i = movingIx + 1; i < heads.length; i++) {
      if ((heads[i] as TopicSite).level <= movingHead.level) return i;
    }
    return heads.length;
  })();
  const inMovingSubtree = (ordinal: number) =>
    movingHead != null && ordinal >= movingHead.ordinal && ordinal < highlightEnd;
  const moveReason = !online ? OFFLINE_REASON : null;
  const stepNote = (id: string, r: string) => ({ id, rev: r, text, file });
  return (
    <div data-day-body className="org-body type-body max-w-[75ch] text-ink">
      <OrgBlocks
        blocks={doc.blocks}
        hooks={{
          sectionKey: (b) => {
            const h = siteOf(b.from);
            return (h && preview?.keyOf(h.ordinal)) ?? `${b.from}`;
          },
          sectionData: (b) => {
            const h = siteOf(b.from);
            if (!h) return {};
            const base =
              h.level === 1
                ? { 'data-section': h.ordinal, 'data-topic': h.ordinal }
                : { 'data-section': h.ordinal };
            return move && inMovingSubtree(h.ordinal)
              ? { ...base, 'data-move-highlight': 'true' }
              : base;
          },
          headingEnd: (b) => {
            const h = siteOf(b.from);
            if (!h) return null;
            const name = names[h.ordinal] ?? h.line;
            if (move) {
              if (movingHead && h.ordinal === movingHead.ordinal) {
                return (
                  <SectionMoveControls
                    name={name}
                    pos={move.busy ? null : movingPosition(move)}
                    focusDir={move.focusDir}
                    steps={move.steps}
                    onStep={(dir) => {
                      if (rev === null) return;
                      actions.step(stepNote(noteId, rev), move.current, name, dir);
                    }}
                    onDone={() => void actions.doneMove()}
                    onCancel={actions.userCancelMove}
                  />
                );
              }
              // Every other row's controls are disabled while a move is pending.
              return (
                <RowActions dimmed>
                  <RowAction icon="edit" aria-label={`Edit “${name}”`} disabled />
                  <RowAction icon="ellipsis" aria-label={`More actions for “${name}”`} disabled />
                </RowActions>
              );
            }
            const pos = actions.siblingsOf(text, { ordinal: h.ordinal, line: h.line });
            const parentName = pos?.parent
              ? (names[pos.parent.ordinal] ?? pos.parent.line.replace(/^\*+\s*/u, ''))
              : null;
            const moveWhy =
              moveReason ??
              (pos?.count === 1
                ? parentName
                  ? `Only heading under “${parentName}”`
                  : 'Only top-level heading'
                : undefined);
            const subtreeIds = (() => {
              // Count of this heading's descendant headings (for the sheet's subtitle).
              let n = 0;
              for (let i = h.ordinal + 1; i < heads.length; i++) {
                if ((heads[i] as TopicSite).lineNo >= h.endLine) break;
                n++;
              }
              return n;
            })();
            return (
              <>
                <RowActions
                  dimmed={editDim && addDim}
                  onKeyDown={(e: KeyboardEvent<HTMLSpanElement>) => {
                    if (!canEdit || rev === null) {
                      if (previewActive) onCheckBlocked();
                      return;
                    }
                    sectionActionsKeyDown(e, {
                      inMove: false,
                      onStep: (dir) =>
                        actions.step(
                          stepNote(noteId, rev),
                          { ordinal: h.ordinal, line: h.line },
                          name,
                          dir,
                        ),
                      onDone: () => undefined,
                      onCancel: () => undefined,
                    });
                  }}
                >
                  <RowAction
                    icon="edit"
                    aria-label={`Edit “${name}”`}
                    disabled={editDim}
                    onClick={() => {
                      if (!canEdit) {
                        if (previewActive) onCheckBlocked();
                        return;
                      }
                      onEdit(sections[h.ordinal] as Section, name);
                    }}
                  />
                  <SectionActionsMenu
                    name={name}
                    subtopicCount={subtreeIds}
                    ownNote={headingHasOwnId(text, { ordinal: h.ordinal, line: h.line }) === true}
                    disabled={editDim && addDim}
                    actions={[
                      {
                        kind: 'add',
                        label: 'Add under',
                        onSelect: () => {
                          if (!canAdd || rev === null) {
                            if (previewActive) onCheckBlocked();
                            return;
                          }
                          onAdd(h, rev, name);
                        },
                        disabled: addDim,
                      },
                      {
                        kind: 'move',
                        label: 'Move',
                        onSelect: () => {
                          if (!canEdit || rev === null) {
                            if (previewActive) onCheckBlocked();
                            return;
                          }
                          if (moveWhy) return;
                          actions.start(
                            stepNote(noteId, rev),
                            { ordinal: h.ordinal, line: h.line },
                            name,
                          );
                        },
                        disabled: editDim || !!moveWhy,
                        ...(moveWhy ? { why: moveWhy } : {}),
                      },
                      {
                        kind: 'delete',
                        label: `Delete${subtreeIds > 0 ? ` with ${subtreeIds} subtopic${subtreeIds === 1 ? '' : 's'}` : ''}`,
                        onSelect: () => {
                          if (!canEdit || rev === null) {
                            if (previewActive) onCheckBlocked();
                            return;
                          }
                          void actions.requestDelete(
                            stepNote(noteId, rev),
                            { ordinal: h.ordinal, line: h.line },
                            name,
                          );
                        },
                        disabled: editDim || !!moveReason,
                        ...(moveReason ? { why: moveReason } : {}),
                        destructive: true,
                      },
                    ]}
                  />
                </RowActions>
              </>
            );
          },
          replaceOwn: (b) => {
            const h = siteOf(b.from);
            return h ? editor(sections[h.ordinal] as Section) : null;
          },
          sectionEnd: (b) => {
            const h = siteOf(b.from);
            return h ? composer(h) : null;
          },
        }}
      />
      {move && (
        <MoveBar
          name={move.name}
          steps={move.steps}
          busy={move.busy}
          onCancel={actions.userCancelMove}
          onDone={() => void actions.doneMove()}
        />
      )}
    </div>
  );
}
