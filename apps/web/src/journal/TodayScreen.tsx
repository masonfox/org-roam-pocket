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
  dayNodeOf,
  editedSection,
  dayOutline,
  journalPath,
  journalTitle,
  subtopicOf,
  underProblem,
  sectionText,
  JOURNAL_PROBLEMS,
  type DayOutline,
  type Section,
  type TopicSite,
} from '@org-roam-pocket/org';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type SetStateAction,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import { ApiError, type IndexSnapshot, type NotesApi } from '../api/client';
import { NotCachedError } from '../offline/cache';
import { noteQuery, queryKeys } from '../api/queries';
import { useOnline } from '../api/useOnline';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/icons';
import { ScreenRow, ShellStatus } from '../shell/chrome';
import { ListRow, RowList } from '../components/ListRow';
import { OrgBlocks, OrgProvider } from '../read/OrgView';
import type { NoteLookup, NoteSummary } from '../read/lookup';
import { classifyDraft, defaultStorage, type Draft } from '../editor/drafts';
import { isSaving, NOTE_STILL_SAVING, useNoteSaving } from '../editor/pending-saves';
import type { SectionClose } from './SectionEditor';
import type { StatusUpdate } from '../sync/status';
import type { ClaimStatus } from '../sync/status-owner';
import { useKeyboardOpen } from '../editor/keyboard';
import { useDeviceDay, type Clock } from './clock';
import { DayNav, shortDay } from './DayNav';
import {
  captureDay,
  fallbackName,
  journalRequestProblem,
  topicRequest,
  underRequest,
} from './requests';
import { useJournalWrite } from './useJournalWrite';
import {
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
import { queuedMarker } from '../offline/QueueScreen';

/** The section field: CodeMirror and the save flow load with the first pencil tap. */
const SectionEditor = lazy(() => import('./SectionEditor'));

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
/** The composers' hint: what the typed lines become, and how to type them. */
export const COMPOSER_HINT = 'Enter adds. Shift+Enter starts its text on a new line.';
/** On touch (Mason, Q119): Return is a new line, the Add button adds. */
export const TOUCH_COMPOSER_HINT =
  'The first line is the heading; Return starts its text. Tap Add to add.';
/** The subtopic composer's name and placeholder. */
export const subtopicLabel = (name: string) => `New subtopic under ${name}`;
/** While a subtopic composer holds text, other edits of its day wait (one at a time). */
export const finishAddingFirst = (name: string) => `Finish adding under “${name}” first.`;
/** A subtopic whose heading can no longer be placed (renamed, moved or deleted elsewhere). */
export const headingChanged = (name: string) =>
  `The heading “${name}” changed elsewhere. Your text is kept.`;

/** The empty state's note: what the first line will create, the path in the code face (C13). */
function FirstLineNote({ day }: { day: string }) {
  return (
    <>
      The first line creates <code className="font-code">{journalPath(day)}</code> with the ID {day}{' '}
      and the title “{journalTitle(day)}”.
    </>
  );
}

export interface TodayScreenProps {
  api: NotesApi;
  /** A picked day (`#/today/<date>`), or null for the device's today. */
  date: string | null;
  clock: Clock;
  index: IndexSnapshot | null;
  indexError: boolean;
  onRetryIndex: () => void;
  lookup: NoteLookup;
  claimStatus?: ClaimStatus | undefined;
  recent?: readonly NoteSummary[];
  /** Opens a note (a recent row, the day as a note). */
  onOpen: (id: string) => void;
  /** Shows another day; null is Today. */
  onDay: (date: string | null) => void;
  /** Open the new-topic field at once (the New tab's journal shortcut), used once. */
  addOnOpen?: boolean;
  onAddOpened?: () => void;
  /** The composers' state, kept by the shell across day routes (else this screen's own). */
  drafts?: TodayDraftsState;
  /** The shell's sync status, told by the section field's save flow. */
  onStatus?: (status: StatusUpdate, message: string | null) => void;
  /** The device's journal queue (batch 11): offline text goes there. */
  queue?: Pick<JournalQueue, 'add'>;
  queueState?: QueueState;
  /** An entry was queued while online (the shell flushes). */
  onQueued?: () => void;
}

/** A heading's section open for editing. */
interface Editing {
  /** This opening of the field: a late close of an earlier one never closes it. */
  session: number;
  /** The heading as named in the text the field started from. */
  target: { ordinal: number; line: string };
  name: string;
  note: { id: string; file: string; rev: string; text: string };
  range: { from: number; end: number };
  initial: string;
  restored: Draft | null;
  /** `restored` came from the shell's memory, not from storage (HC). */
  unkept: boolean;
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

/** A new section-field session number (unique for the page's life). */
let sessionCount = 0;
const newSession = () => ++sessionCount;
/** A new composer draft instance number (unique for the page's life). */
let draftCount = 0;
export const newDraftGen = () => ++draftCount;

/**
 * The draft after its send `sent` settled (`written` or not): cleared when it
 * was written, back to editable when not, and left alone when it is no longer
 * the instance that was sent (round 2, GE).
 */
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
 * The composers' field (C12): a raised surface with a 1px `--border`, the
 * typed text in the reading face and the placeholder in the UI face. One row
 * is a pill (`--radius-pill`); a field of more rows (focused, or holding a
 * new line) keeps the card radius (`--radius-lg`), since a pill's half-height
 * corners would cut into the lines of a taller field.
 */
function field(rows: number): string {
  return `min-h-11 w-full resize-none border border-solid border-border bg-raised px-4 py-2.5 font-reading fs-17 leading-[1.4] text-ink placeholder:font-ui placeholder:fs-15 placeholder:text-muted ${
    rows > 1 ? 'rounded-lg' : 'rounded-pill'
  }`;
}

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
  const [editing, setEditing] = useState<Editing | null>(null);
  /** The section field holds text this device could not keep, or its save is out (HC). */
  const [sectionHeld, setSectionHeld] = useState(false);
  /** The shell's copy of a section field's draft storage could not keep (HC). */
  const keepSection = (id: string, draft: Draft | null) =>
    setDrafts((d) => {
      const sections = d.sections ?? {};
      if (draft === null && !(id in sections)) return d;
      const rest = Object.fromEntries(Object.entries(sections).filter(([k]) => k !== id));
      return { ...d, sections: draft === null ? rest : { ...rest, [id]: draft } };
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
  const setUnder = (next: Under | null | ((u: Under | null) => Under | null)) =>
    setUnderOn(day, typeof next === 'function' ? next : () => next);
  const setUnderText = (text: string) =>
    setUnder((u) => (u && u.sending === null ? { ...u, text } : u));
  const isToday = day === deviceDay;
  /** The live Today held on a day that is no longer the device's. */
  const pinned = date === null && !isToday;
  /** The day an entry is captured on: the day shown when pinned, else D12's. */
  const captureTarget = () => (pinned ? day : captureDay(clock, date));
  const online = useOnline();
  const touch = useKeyboardOpen();
  const hint = touch ? TOUCH_COMPOSER_HINT : COMPOSER_HINT;
  const node = index ? dayNodeOf(index.nodes, day) : null;
  const note = useQuery({ ...noteQuery(api, node?.id ?? ''), enabled: node !== null });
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
  const whyId = useId();
  // A send out from either composer, this screen's or one before a remount
  // (the shell keeps it): every send waits for it (round 2, GE).
  const topicSending = topic.sending !== null;
  const underSending = under?.sending != null;
  const pending =
    write.state.kind === 'pending' ||
    topicSending ||
    Object.values(drafts.unders).some((u) => u.sending !== null);
  const queryClient = useQueryClient();
  // Batch 11: offline, or while entries wait (captured order: nothing
  // overtakes them), new text goes to the queue.
  const queuedAll = props.queueState?.entries ?? [];
  const queueing = !online || queuedAll.length > 0;
  const [queueError, setQueueError] = useState<{ from: 'topic' | 'under'; message: string } | null>(
    null,
  );
  /** Stores `input` on the device; null once queued, else why not (the text stays). */
  const enqueue = async (input: QueueInput, from: 'topic' | 'under'): Promise<string | null> => {
    setQueueError(null);
    if (!props.queue) {
      const message = 'This device cannot queue text. Nothing was added; your text is kept.';
      setQueueError({ from, message });
      return message;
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
  const [topicFocused, onTopicFocus, onTopicBlur] = useFocusedAfterPress();
  const topicRef = useRef<HTMLTextAreaElement | null>(null);
  const underRef = useRef<HTMLTextAreaElement | null>(null);
  // Which composer the last write came from (its message shows there).
  const [sentFrom, setSentFrom] = useState<'topic' | 'under' | null>(null);
  // A stored draft of the shown day that the pencils and pluses wait for.
  const [draftNotice, setDraftNotice] = useState<
    | { kind: 'elsewhere' }
    | { kind: 'conflict' }
    | { kind: 'unsaved'; name: string; offline?: true }
    | null
  >(null);
  const openSession = useRef<number | null>(null);
  useLayoutEffect(() => {
    openSession.current = editing?.session ?? null;
  });

  // Another day: the open section closes (its draft stays on this device,
  // unsent) and the next day's draft is looked at afresh. An empty subtopic
  // composer closes; one holding text keeps its day and heading, and shows
  // again on its day.
  const [checkedFor, setCheckedFor] = useState<string | null>(null);
  // The check ran on the device's copy: it runs again on the server's day (round 2, QA).
  const [checkedCache, setCheckedCache] = useState(false);
  if (shownDay !== day) {
    setShownDay(day);
    setEditing(null);
    setDraftNotice(null);
    setCheckedFor(null);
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
  // The shown text read once per text (every keystroke in a composer re-renders the day).
  const loadedText = loaded?.text;
  const outline = useMemo(
    () => (loadedText === undefined ? null : dayOutline(loadedText)),
    [loadedText],
  );
  // Back online with the server's day: a draft that waited offline opens (PE).
  if (
    draftNotice?.kind === 'unsaved' &&
    draftNotice.offline &&
    online &&
    loaded &&
    !loaded.fromCache &&
    checkedFor !== null
  ) {
    setDraftNotice(null);
    setCheckedFor(null);
  }
  if (loaded && (checkedFor !== loaded.id || (checkedCache && !loaded.fromCache)) && !daySaving) {
    setCheckedFor(loaded.id);
    setCheckedCache(loaded.fromCache !== undefined);
    const storage = defaultStorage();
    // A draft the shell holds because storage could not is newer than storage's (HC).
    const unkept = drafts.sections?.[loaded.id] ?? null;
    const found = unkept
      ? ({ kind: 'restore', draft: unkept } as const)
      : storage
        ? classifyDraft(storage, loaded)
        : ({ kind: 'none' } as const);
    if (found.kind === 'restore') {
      const d = found.draft;
      const es = d.conflictId === undefined ? editedSection(d.baseText, d.text) : null;
      const name = es ? (dayOutline(d.baseText).names[es.section.ordinal] ?? es.section.line) : '';
      // Offline, or the day from the device: the draft waits, shown, not
      // editable (review round 1, PE); it opens once the server's day is back.
      if (es && (!online || loaded.fromCache)) {
        setDraftNotice({ kind: 'unsaved', name, offline: true });
      } else if (es) {
        setEditing({
          session: newSession(),
          target: { ordinal: es.section.ordinal, line: es.section.line },
          name,
          note: loaded,
          range: { from: es.section.from, end: es.section.end },
          initial: es.field,
          restored: d,
          unkept: unkept !== null,
        });
      } else setDraftNotice({ kind: d.conflictId === undefined ? 'elsewhere' : 'conflict' });
    }
  }
  const openSection = (s: Section, name: string) => {
    // Never on the device's copy, never offline (PC, PE).
    if (!loaded || loaded.fromCache || !online || isSaving(loaded.id)) return;
    // One composer or section at a time: an empty composer closes.
    closeUnder();
    setEditing({
      session: newSession(),
      target: { ordinal: s.ordinal, line: s.line },
      name,
      note: loaded,
      range: { from: s.from, end: s.end },
      initial: sectionText(loaded.text, s),
      restored: null,
      unkept: false,
    });
  };
  /**
   * The field of `from` closed. Only that session's field closes (a late
   * Save of another day's field leaves the open one alone), and only a saved
   * text reaches the Query cache: a kept draft (Not synced, Conflict) stays
   * on this device, and every pencil and plus of the day waits for it.
   */
  const closeSection = (from: Editing, how: SectionClose) => {
    const id = from.note.id;
    const current = openSession.current === from.session;
    if (current) setEditing(null);
    if (how.kind === 'kept') {
      if (current) {
        setDraftNotice(how.conflict ? { kind: 'conflict' } : { kind: 'unsaved', name: from.name });
      }
      return;
    }
    if (how.kind === 'saved') {
      // The saved text at once, then the saved rev from the server (D14 rule 4).
      queryClient.setQueryData(queryKeys.note(id), (n: typeof loaded) =>
        n ? { ...n, text: how.text } : n,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.index, exact: true });
    }
    // Discarded: the server's text again (a restored draft may have been shown).
    void queryClient.invalidateQueries({ queryKey: queryKeys.note(id), exact: true });
  };
  /**
   * Day navigation and leaving Today wait while the section field holds text
   * this device could not keep, or its save is out (round 3, HC): the field
   * and its warning are brought into view instead.
   */
  const showHeld = () =>
    document.querySelector('[data-section-editor]')?.scrollIntoView?.({ block: 'nearest' });
  const goDay = (to: string | null) => (sectionHeld ? showHeld() : onDay(to));
  const open = (id: string) => (sectionHeld ? showHeld() : onOpen(id));
  const sectionEditor = (s: Section | null) => {
    if (!editing) return null;
    if (s && !(s.ordinal === editing.target.ordinal && s.line === editing.target.line)) return null;
    const session = editing;
    return (
      <Suspense
        fallback={
          <p role="status" className="type-ui text-muted">
            Loading editor…
          </p>
        }
      >
        <SectionEditor
          key={editing.session}
          api={api}
          note={editing.note}
          range={editing.range}
          initial={editing.initial}
          restored={editing.restored}
          unkept={editing.unkept}
          name={editing.name}
          onStatus={props.onStatus}
          onClose={(how) => closeSection(session, how)}
          onHeld={setSectionHeld}
          onFallback={(d) => keepSection(session.note.id, d)}
        />
      </Suspense>
    );
  };
  const underHeld = under !== null && underText.trim() !== '';
  const blockedBy = editing
    ? finishEditingFirst(editing.name)
    : underHeld && under
      ? finishAddingFirst(under.name)
      : null;

  // The "Add to today…" composer.
  const topicEntry = subtopicOf(topicText);
  const topicProblemNow = underProblem(topicText);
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
      written = queueing
        ? (await enqueue(input, 'topic')) === null
        : await write.send(request, { offline: () => enqueue(input, 'topic') });
    } finally {
      setTopic((t) => settleSend(t, sent, written, NO_TOPIC) ?? NO_TOPIC);
    }
  };
  /** Focuses the composer in the same tap (iOS opens the keyboard only inside the gesture). */
  const focusTopic = () => {
    topicRef.current?.focus();
  };

  // The New tab's shortcut: focus the composer once on arrival.
  const [autoOpened, setAutoOpened] = useState(false);
  if (props.addOnOpen && !autoOpened) {
    setAutoOpened(true);
    props.onAddOpened?.();
  }
  // Focused once rendered (after a navigation, iOS may keep the keyboard closed).
  useEffect(() => {
    if (autoOpened) topicRef.current?.focus();
  }, [autoOpened]);

  // The subtopic composer.
  const closeUnder = () => {
    // Never while its send is out: the text and the form for its answer stay.
    if (under?.sending) return;
    setUnder(null);
    if (sentFrom === 'under') write.reset();
  };
  const openUnder = (site: TopicSite, rev: string, name: string) => {
    if (underHeld || draftNotice !== null) return;
    flushSync(() => {
      if (sentFrom === 'under') write.reset();
      setUnder({ day, site, rev, name, text: '', gen: newDraftGen(), sending: null });
    });
    const field = underRef.current;
    field?.focus();
    field?.closest('form')?.scrollIntoView?.({ block: 'nearest' });
  };
  const underProblemNow = under ? underProblem(underText) : null;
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
      written = queueing
        ? (await enqueue(input, 'under')) === null
        : await write.send(request, { offline: () => enqueue(input, 'under') });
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
  // when this text has it where the entry saw it, everything else after the day.
  const queuedHere = queuedAll.filter((e) => e.date === day);
  const placedQueued = (site: TopicSite) =>
    queuedHere.filter(
      (e) => e.under && e.under.ordinal === site.ordinal && e.under.line === site.line,
    );
  const headingHere = (e: QueueEntry) =>
    e.under !== undefined &&
    outline !== null &&
    note.data?.id === node?.id &&
    outline.heads.some((h) => h.ordinal === e.under?.ordinal && h.line === e.under.line);
  const queuedAfter = queuedHere.filter((e) => !headingHere(e));

  /** The subtopic composer, where the new heading will land: indented one level deeper, its stars in the margin. */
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
    const stars = { '--org-line': '44px' } as CSSProperties;
    const underRows = Math.min(Math.max(underText.split('\n').length, 2), 6);
    return (
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void submitUnder();
        }}
        className="mt-2 flex scroll-mb-[calc(var(--tabbar-height)+env(safe-area-inset-bottom)+96px)] flex-col gap-2 pl-(--org-indent)"
        data-journal-form="under"
        data-level={site.level + 1}
        aria-label={label}
      >
        <div className="relative">
          <span aria-hidden="true" className="org-stars" data-org="stars" style={stars}>
            {'*'.repeat(site.level + 1)}
          </span>
          <textarea
            ref={(el) => {
              underRef.current = el;
            }}
            rows={underRows}
            aria-label={label}
            aria-describedby={`${whyId}-under`}
            placeholder={label}
            enterKeyHint={touch ? 'enter' : 'send'}
            readOnly={underSending}
            aria-busy={underSending}
            value={underText}
            onChange={(e) => setUnderText(e.target.value)}
            onKeyDown={composerKeys(() => void submitUnder(), closeUnder, touch, underSending)}
            className={field(underRows)}
          />
        </div>
        <p id={`${whyId}-under`} className="type-ui m-0 fs-13 text-muted">
          {pinned ? `Adds to ${journalTitle(under.day)}.` : hint}
        </p>
        {shown && <p className="type-ui m-0 text-muted">{shown}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" variant="primary" disabled={pending || underProblemNow !== null}>
            {underSending ? 'Adding…' : 'Add'}
          </Button>
          <Button variant="quiet" onClick={closeUnder} disabled={pending}>
            Cancel
          </Button>
        </div>
        {!online && <p className="type-ui m-0 text-muted">{QUEUE_HINT}</p>}
        {writeError('under')}
      </form>
    );
  };

  /**
   * A subtopic whose heading this day's text no longer has where it was
   * (renamed, moved or deleted elsewhere): kept at the top of the day with its
   * text and Discard, never sent elsewhere on its own (round 2, GD).
   */
  const placedUnder =
    under !== null &&
    outline !== null &&
    outline.heads.some((h) => h.ordinal === under.site.ordinal && h.line === under.site.line);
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
          className={field(2)}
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
        detail={<FirstLineNote day={day} />}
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
  } else if (note.status === 'pending') {
    content = (
      <p role="status" className="type-ui text-muted">
        Loading…
      </p>
    );
  } else if (note.status === 'error') {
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
    // The open section in this text (a restored draft names it in its own base).
    const placed =
      editing !== null &&
      outline !== null &&
      outline.sections.some(
        (x) => x.ordinal === editing.target.ordinal && x.line === editing.target.line,
      );
    // Adding works offline (queued, batch 11); editing a section needs a connection.
    const free = !pending && editing === null && !underHeld;
    content = (
      <>
        {editing && !placed && sectionEditor(null)}
        <DayBody
          outline={outline ?? dayOutline(note.data.text)}
          rev={note.data.rev}
          composer={(site) => (
            <>
              {placedQueued(site).map((e) => (
                <QueuedItem key={e.id} entry={e} level={site.level + 1} />
              ))}
              {underComposer(site)}
            </>
          )}
          onAdd={openUnder}
          canAdd={free && draftNotice === null}
          onEdit={openSection}
          canEdit={online && free && draftNotice === null && !daySaving}
          editor={(x) => (placed ? sectionEditor(x) : null)}
        />
      </>
    );
  }

  const topicHint =
    topicDay !== null && (topicDay !== day || pinned) ? `Adds to ${journalTitle(topicDay)}.` : null;
  const topicShown = problemText(topicProblemNow);
  const topicRows = topicFocused || topicText.includes('\n') ? 3 : 1;
  const composer = (
    // Phones and tablets (below 1024 px, with the tab bar): pinned just above
    // the tab bar, safe-area aware, under a 1px `--border` rule (C12). From 1024 px: under the day header, the
    // width of the content.
    <div
      data-composer-dock
      className="fixed inset-x-0 bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom))] z-10 border-0 border-t border-solid border-border bg-surface pt-2 pr-[max(var(--space-4),env(safe-area-inset-right))] pb-2 pl-[max(var(--space-4),env(safe-area-inset-left))] lg:static lg:z-auto lg:mb-6 lg:border-0 lg:bg-transparent lg:p-0"
    >
      <form
        data-composer
        aria-label={topicLabel}
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void submitTopic();
        }}
        className="mx-auto flex max-w-2xl flex-col gap-1.5 lg:max-w-none"
      >
        {(topicShown || topicHint || (topicFocused && topicText !== '')) && (
          <p className="type-ui m-0 fs-13 text-muted">{topicShown ?? topicHint ?? hint}</p>
        )}
        {writeError('topic')}
        <div className="flex items-end gap-2">
          <textarea
            ref={(el) => {
              topicRef.current = el;
            }}
            rows={topicRows}
            aria-label={topicLabel}
            aria-describedby={online ? undefined : whyId}
            placeholder={topicPlaceholder}
            enterKeyHint={touch ? 'enter' : 'send'}
            disabled={editing !== null}
            readOnly={topicSending}
            aria-busy={topicSending}
            value={topicText}
            onChange={(e) => {
              // The day is captured when it first holds text, kept until sent or emptied.
              const text = e.target.value;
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
            }}
            onFocus={onTopicFocus}
            onBlur={onTopicBlur}
            onKeyDown={composerKeys(
              () => void submitTopic(),
              (field) => field.blur(),
              touch,
              topicSending,
            )}
            className={field(topicRows)}
          />
          {/* Add (Mason, Q119), styled like the field (C12): a raised round
              button with a 1px border, its plus in the accent. */}
          <Button
            type="submit"
            variant="secondary"
            data-composer-add
            aria-label={
              topicSending ? 'Adding…' : isToday ? 'Add to today' : `Add to ${shortDay(day)}`
            }
            icon={
              <span className="inline-flex text-accent">
                <Icon name="new" size={20} />
              </span>
            }
            disabled={!canSendTopic}
            // A 44px circle: the plus alone, without the label's side padding.
            className="size-11 shrink-0 px-0!"
          />
        </div>
      </form>
    </div>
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
      <div data-today={day}>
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
        />
        {composer}
        {!online && (
          <p id={whyId} data-why data-offline className="type-ui -mt-2 mb-6 text-muted">
            {TODAY_OFFLINE}
            {node && <span className="block">{TODAY_EDIT_OFFLINE}</span>}
          </p>
        )}
        {blockedBy && (
          <p data-why className="type-ui -mt-2 mb-6 text-muted">
            {blockedBy}
          </p>
        )}
        {daySaving && !editing && node && (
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
        {strandedComposer}
        {content}
        {queuedAfter.length > 0 && (
          <section aria-label="Queued for this day" data-queued-list className="org-body mt-6">
            {queuedAfter.map((e) => (
              <QueuedItem key={e.id} entry={e} level={1} />
            ))}
          </section>
        )}
        {isToday && props.recent && props.recent.length > 0 && (
          <div className="mt-8">
            <RowList label="Recently edited">
              {props.recent.slice(0, 3).map((n) => (
                <ListRow
                  key={n.key}
                  title={n.title}
                  type={n.type}
                  {...(n.href ? { onSelect: () => open(n.key) } : {})}
                />
              ))}
            </RowList>
          </div>
        )}
      </div>
    </OrgProvider>
  );
}

/**
 * The composer's focus, for its height (three rows while focused). When a
 * press (mouse, pen or touch) takes the focus away, the field shrinks only
 * once that press is over: shrinking at once moved whatever was pressed
 * below or beside it (Add, a plus) from under the pointer before its click,
 * so the click did nothing (found by the batch 11 browser tests).
 */
function useFocusedAfterPress(): [boolean, () => void, () => void] {
  const [focused, setFocused] = useState(false);
  const pressing = useRef(false);
  const waiting = useRef(false);
  useEffect(() => {
    const down = () => {
      pressing.current = true;
    };
    const up = () => {
      // After this press's click, which the browser sends in the same task.
      setTimeout(() => {
        pressing.current = false;
        if (waiting.current) {
          waiting.current = false;
          setFocused(false);
        }
      }, 0);
    };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', up, true);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('pointerup', up, true);
      document.removeEventListener('pointercancel', up, true);
    };
  }, []);
  const onFocus = () => {
    waiting.current = false;
    setFocused(true);
  };
  const onBlur = () => {
    if (pressing.current) waiting.current = true;
    else setFocused(false);
  };
  return [focused, onFocus, onBlur];
}

/**
 * A queued entry shown in the day (batch 11, offline-queue "Queue a topic",
 * "Queue under an existing topic"): its heading at the level it will have,
 * its text, and the marker `queued` or `queued · under <topic>`. Not part
 * of the day's text until it is added; never a control.
 *
 * C16 (offline-queue "Queued entry card"): each entry is a card with a dashed
 * 1px `--status-queued` border and the card radius closest to 12px
 * (`--radius-md`). The top row holds the title in the reading face at its
 * heading's size, and the marker at the right (above the title when both do not
 * fit on one line: the row wraps in reverse), so the card never relies on
 * colour alone. The stars sit in the row before the title (the card's border
 * leaves no margin for them).
 */
function QueuedItem({ entry, level }: { entry: QueueEntry; level: number }) {
  const { heading, body } = splitEntry(entry.text);
  const size = level === 1 ? 'text-org-h1' : level === 2 ? 'text-org-h2' : 'text-org-h3';
  // Like the day's own headings: levels 1 and 2 are 600, level 3 and below 400 italic.
  const weight = level <= 2 ? 'font-semibold' : 'font-normal italic';
  return (
    <div
      data-queued={entry.id}
      data-level={level}
      className={`mt-3 flex flex-col gap-1 rounded-md border border-dashed border-status-queued px-4 py-3 type-body ${
        level > 1 ? 'ml-(--org-indent)' : ''
      }`}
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
          className="type-ui ml-auto min-w-0 fs-13 wrap-anywhere text-status-queued"
        >
          {queuedMarker(entry)}
        </span>
      </div>
      {body.trim() !== '' && <p className="m-0 whitespace-pre-wrap break-words text-ink">{body}</p>}
    </div>
  );
}

/**
 * Quiet controls on the day (Mason, 2026-12-16): muted, never accent, always
 * shown, 44 by 44 px boxes centred on the heading's line. Tight to the
 * heading: the pencil's icon 5 px after the text, the plus's 3 px after the
 * pencil's. Neither box covers the heading text, so the two boxes overlap by
 * 20 px and the plus is on top there: a tap reaches the pencil in the 24 px
 * from the text to the plus's icon, and the plus in its whole box.
 * Their focus ring follows a pill (`--radius-pill`), like the composer (C12).
 */
const QUIET_ICON =
  'inline-flex size-11 shrink-0 cursor-pointer items-center justify-start rounded-pill border-0 bg-transparent py-0 pr-0 text-muted hover:text-ink disabled:cursor-default disabled:opacity-40';
const PENCIL = `${QUIET_ICON} pl-[5px]`;
const PLUS = `${QUIET_ICON} -ml-5 pl-0`;

/**
 * The day's text in the read view's nested sections: every heading with a
 * quiet pencil (its section edited in place, or the open field instead) and a
 * quiet plus (a subtopic, its composer at the end of the heading's subtree).
 */
function DayBody({
  outline,
  rev,
  composer,
  onAdd,
  canAdd,
  onEdit,
  canEdit,
  editor,
}: {
  /** The day's text read once (`dayOutline`, memoized by the screen). */
  outline: DayOutline;
  rev: string;
  /** The subtopic composer at the end of this heading's subtree, or null. */
  composer: (site: TopicSite) => ReactNode;
  onAdd: (site: TopicSite, rev: string, name: string) => void;
  canAdd: boolean;
  onEdit: (section: Section, name: string) => void;
  canEdit: boolean;
  /** The open section field in place of this section, or null. */
  editor: (section: Section) => ReactNode;
}) {
  const { doc, heads, sections, names } = outline;
  // Heading blocks and journal headings are the same lines, in the same order.
  const byLine = new Map(heads.map((h) => [h.lineNo, h]));
  const siteOf = (from: number) => byLine.get(from);
  return (
    <div data-day-body className="org-body type-body text-ink">
      <OrgBlocks
        blocks={doc.blocks}
        hooks={{
          sectionData: (b) => {
            const h = siteOf(b.from);
            if (!h) return {};
            return h.level === 1
              ? { 'data-section': h.ordinal, 'data-topic': h.ordinal }
              : { 'data-section': h.ordinal };
          },
          headingEnd: (b) => {
            const h = siteOf(b.from);
            if (!h) return null;
            const name = names[h.ordinal] ?? h.line;
            return (
              <>
                <button
                  type="button"
                  className={PENCIL}
                  aria-label={`Edit “${name}”`}
                  disabled={!canEdit}
                  onClick={() => onEdit(sections[h.ordinal] as Section, name)}
                >
                  <Icon name="edit" size={16} />
                </button>
                <button
                  type="button"
                  className={PLUS}
                  aria-label={`Add under ${name}`}
                  disabled={!canAdd}
                  onClick={() => onAdd(h, rev, name)}
                >
                  <Icon name="new" size={16} />
                </button>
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
    </div>
  );
}
