/**
 * Task 9.2: Today (journal-today "Today screen", "Empty day", "Add a topic",
 * "Add under an existing topic", "Date picker and day stepping"). The app's
 * start screen (`#/`, `#/today`), or any day (`#/today/<YYYY-MM-DD>`).
 *
 * The day's file comes from the index (`dayNodeOf`: `journal/<date>.org`, else
 * the file whose ID is the date) and its text from the note query; the topics
 * are rendered by the read view (OrgBlocks). Writes go through
 * useJournalWrite; nothing is written until the user adds text. A pencil on
 * every heading edits that heading's section in place (SectionEditor: the
 * note's own save flow, Mason's decision of 2026-12-16).
 */
import {
  addDays,
  dayNodeOf,
  editedSection,
  headingSections,
  journalHeadings,
  journalPath,
  journalTitle,
  parseOrgDocument,
  topicProblem,
  underProblem,
  sectionText,
  JOURNAL_PROBLEMS,
  type Section,
  type TopicSite,
} from '@org-roam-pocket/org';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import { ApiError, type IndexSnapshot, type NotesApi } from '../api/client';
import { noteQuery, queryKeys } from '../api/queries';
import { useOnline } from '../api/useOnline';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/icons';
import { ListRow, RowList } from '../components/ListRow';
import { OrgBlocks, OrgProvider } from '../read/OrgView';
import type { NoteLookup, NoteSummary } from '../read/lookup';
import { classifyDraft, defaultStorage, type Draft } from '../editor/drafts';
import type { StatusUpdate } from '../sync/status';
import type { ClaimStatus } from '../sync/status-owner';
import { useDeviceDay, type Clock } from './clock';
import { captureDay, topicRequest, underRequest } from './requests';
import { JOURNAL_NEEDS_CONNECTION, useJournalWrite } from './useJournalWrite';

/** The section field: CodeMirror and the save flow load with the first pencil tap. */
const SectionEditor = lazy(() => import('./SectionEditor'));

export const EMPTY_TODAY = 'Nothing written today yet';
/** Offline on Today: adding and editing both wait for a connection (until batch 11). */
export const TODAY_OFFLINE = 'Adding to or editing the journal needs a connection';
/** A day with a stored draft the section field cannot show (changes in several sections). */
export const DAY_DRAFT_ELSEWHERE =
  'This day has unsaved changes on this device in more than one place. Open it as a note to see them.';
/** A day whose stored draft is in conflict. */
export const DAY_DRAFT_CONFLICT =
  'This day has a draft in conflict on this device. Open it as a note to see it.';
/** While a section is open, adding waits (one edit of a note at a time). */
export const finishEditingFirst = (name: string) => `Finish editing “${name}” first.`;
export const EMPTY_DAY = 'Nothing written on this day yet';
/** The "Add under" field's placeholder: what the typed lines become. */
export const SUBTOPIC_PLACEHOLDER = 'Subtopic on the first line, its text on the next lines';

/** The empty state's note: what the first line will create. */
export function firstLineNote(day: string): string {
  return `The first line creates ${journalPath(day)} with the ID ${day} and the title “${journalTitle(day)}”.`;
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
  /** The shell's sync status, told by the section field's save flow. */
  onStatus?: (status: StatusUpdate, message: string | null) => void;
}

/** A heading's section open for editing. */
interface Editing {
  /** The heading as named in the text the field started from. */
  target: { ordinal: number; line: string };
  name: string;
  note: { id: string; file: string; rev: string; text: string };
  range: { from: number; end: number };
  initial: string;
  restored: Draft | null;
}

type Adding =
  { kind: 'topic'; day: string } | { kind: 'under'; day: string; site: TopicSite; rev: string };

const FIELD =
  'min-h-11 w-full rounded-md border border-solid border-border bg-sunken px-3 py-2.5 font-reading text-[17px] text-ink';

export function TodayScreen(props: TodayScreenProps) {
  const { api, date, clock, index, indexError, onRetryIndex, lookup, onOpen, onDay } = props;
  const deviceDay = useDeviceDay(clock);
  const day = date ?? deviceDay;
  const isToday = day === deviceDay;
  const online = useOnline();
  const node = index ? dayNodeOf(index.nodes, day) : null;
  const note = useQuery({ ...noteQuery(api, node?.id ?? ''), enabled: node !== null });
  const write = useJournalWrite(api, props.claimStatus);
  const [adding, setAdding] = useState<Adding | null>(null);
  const [heading, setHeading] = useState('');
  const [body, setBody] = useState('');
  const fieldRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const whyId = useId();
  const pending = write.state.kind === 'pending';
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [draftNotice, setDraftNotice] = useState<'elsewhere' | 'conflict' | null>(null);

  // Another day: the open section closes (its flow saves on the way out, as
  // leaving the editor does) and the next day's draft is looked at afresh.
  const [shownDay, setShownDay] = useState(day);
  const [checkedFor, setCheckedFor] = useState<string | null>(null);
  if (shownDay !== day) {
    setShownDay(day);
    setEditing(null);
    setDraftNotice(null);
    setCheckedFor(null);
  }
  // Each day's note, once loaded: a draft of it on this device (the editor's
  // or a section's, one key per note) opens again, as the editor reopens one.
  // A draft that changes one section opens in that section's field; any other
  // is left to the note view, and the pencils wait.
  const loaded = note.data;
  if (loaded && checkedFor !== loaded.id) {
    setCheckedFor(loaded.id);
    const storage = defaultStorage();
    const found = storage ? classifyDraft(storage, loaded) : ({ kind: 'none' } as const);
    if (found.kind === 'restore') {
      const d = found.draft;
      const es = d.conflictId === undefined ? editedSection(d.baseText, d.text) : null;
      if (es) {
        const doc = parseOrgDocument(d.baseText);
        setEditing({
          target: { ordinal: es.section.ordinal, line: es.section.line },
          name: topicName(doc, { ...es.section, lineNo: lineOf(d.baseText, es.section.from) }),
          note: loaded,
          range: { from: es.section.from, end: es.section.end },
          initial: es.field,
          restored: d,
        });
      } else setDraftNotice(d.conflictId === undefined ? 'elsewhere' : 'conflict');
    }
  }
  const openSection = (s: Section, name: string) => {
    if (!loaded) return;
    setEditing({
      target: { ordinal: s.ordinal, line: s.line },
      name,
      note: loaded,
      range: { from: s.from, end: s.end },
      initial: sectionText(loaded.text, s),
      restored: null,
    });
  };
  const closeSection = (how: { kind: 'saved'; text: string } | { kind: 'discarded' }) => {
    const id = editing?.note.id;
    setEditing(null);
    if (!id || how.kind !== 'saved') return;
    // The saved text at once, then the saved rev from the server (D14 rule 4).
    queryClient.setQueryData(queryKeys.note(id), (n: typeof loaded) =>
      n ? { ...n, text: how.text } : n,
    );
    void queryClient.invalidateQueries({ queryKey: queryKeys.note(id), exact: true });
    void queryClient.invalidateQueries({ queryKey: queryKeys.index, exact: true });
  };
  const sectionEditor = (s: Section | null) => {
    if (!editing) return null;
    if (s && !(s.ordinal === editing.target.ordinal && s.line === editing.target.line)) return null;
    return (
      <Suspense
        fallback={
          <p role="status" className="type-ui text-muted">
            Loading editor…
          </p>
        }
      >
        <SectionEditor
          key={`${editing.note.id}:${editing.target.ordinal}`}
          api={api}
          note={editing.note}
          range={editing.range}
          initial={editing.initial}
          restored={editing.restored}
          name={editing.name}
          onStatus={props.onStatus}
          onClose={closeSection}
        />
      </Suspense>
    );
  };
  const blockedBy = editing ? finishEditingFirst(editing.name) : null;

  /**
   * Opens a form and focuses its field in the same tap (iOS opens the
   * keyboard only for a focus inside the user's gesture). The day is
   * captured now: the shown day, or the device's today at this moment.
   */
  /** Focuses the open form's field and scrolls the whole form clear of the tab bar. */
  const reveal = () => {
    const field = fieldRef.current;
    field?.focus();
    field?.closest('form')?.scrollIntoView?.({ block: 'nearest' });
  };
  const open = (next: Adding) => {
    flushSync(() => {
      write.reset();
      setAdding(next);
    });
    reveal();
  };
  const openTopic = () => open({ kind: 'topic', day: captureDay(clock, date) });
  const openUnder = (site: TopicSite, rev: string) => open({ kind: 'under', day, site, rev });
  const close = () => {
    setAdding(null);
    setHeading('');
    setBody('');
    write.reset();
  };

  // The New tab's shortcut: open the field once on arrival.
  const [autoOpened, setAutoOpened] = useState(false);
  if (props.addOnOpen && !autoOpened && adding === null) {
    setAutoOpened(true);
    setAdding({ kind: 'topic', day: captureDay(clock, date) });
    props.onAddOpened?.();
  }
  // Focused once rendered (after a navigation, iOS may keep the keyboard closed).
  useEffect(() => {
    if (autoOpened) reveal();
  }, [autoOpened]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!adding || pending || !online) return;
    const request =
      adding.kind === 'topic'
        ? topicRequest(adding.day, heading, body)
        : underRequest(adding.day, adding.site, adding.rev, body);
    if (await write.send(request)) close();
  };

  const problem = !adding
    ? null
    : adding.kind === 'topic'
      ? topicProblem({ heading, body })
      : underProblem(body);
  // An empty field needs no message: Add is disabled until something is typed.
  const shownProblem =
    problem && problem !== 'empty-heading' && problem !== 'empty-text'
      ? JOURNAL_PROBLEMS[problem]
      : null;

  const form = (site: TopicSite | null) => {
    if (!adding) return null;
    if (site === null ? adding.kind !== 'topic' : adding.kind !== 'under') return null;
    if (adding.kind === 'under' && site && adding.site.ordinal !== site.ordinal) return null;
    const label =
      adding.kind === 'topic'
        ? adding.day === deviceDay
          ? 'New topic for today'
          : `New topic for ${journalTitle(adding.day)}`
        : `New subtopic under “${site && note.data ? topicName(parseOrgDocument(note.data.text), site) : ''}”`;
    return (
      <form
        onSubmit={(e) => void submit(e)}
        className="mt-3 flex scroll-mb-[calc(var(--tabbar-height)+env(safe-area-inset-bottom)+16px)] flex-col gap-3 rounded-lg border border-solid border-border bg-raised p-4"
        data-journal-form={adding.kind}
        aria-label={label}
      >
        {adding.kind === 'topic' ? (
          <>
            <label className="flex flex-col gap-1.5">
              <span className="type-label text-muted uppercase">{label}</span>
              <input
                ref={(el) => {
                  fieldRef.current = el;
                }}
                type="text"
                autoComplete="off"
                enterKeyHint="next"
                value={heading}
                onChange={(e) => setHeading(e.target.value)}
                className={FIELD}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="type-label text-muted uppercase">Text (optional)</span>
              <textarea
                rows={3}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className={FIELD}
              />
            </label>
          </>
        ) : (
          <label className="flex flex-col gap-1.5">
            <span className="type-label text-muted uppercase">{label}</span>
            <textarea
              ref={(el) => {
                fieldRef.current = el;
              }}
              rows={3}
              // "Add under" writes a subtopic (Mason, 2026-12-16): the first line
              // is its heading, one level below the topic; the rest its text.
              placeholder={SUBTOPIC_PLACEHOLDER}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className={FIELD}
            />
          </label>
        )}
        {shownProblem && <p className="type-ui m-0 text-muted">{shownProblem}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="submit"
            variant="primary"
            disabled={!online || pending || problem !== null}
            aria-describedby={online ? undefined : whyId}
          >
            {pending ? 'Adding…' : 'Add'}
          </Button>
          <Button variant="quiet" onClick={close} disabled={pending}>
            Cancel
          </Button>
        </div>
        {!online && (
          <p id={whyId} data-why className="type-ui m-0 text-muted">
            {JOURNAL_NEEDS_CONNECTION}
          </p>
        )}
        {write.state.kind === 'error' && (
          <p role="alert" className="type-ui m-0 text-status-error">
            {write.state.message}
          </p>
        )}
      </form>
    );
  };

  const addLabel = isToday ? 'Add to today' : 'Add a topic';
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
    content =
      adding?.kind === 'topic' ? (
        <p className="type-ui m-0 text-muted">{firstLineNote(day)}</p>
      ) : (
        <EmptyState
          message={isToday ? EMPTY_TODAY : EMPTY_DAY}
          detail={firstLineNote(day)}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="primary" onClick={openTopic} disabled={!online || editing !== null}>
                Start a topic
              </Button>
              <Button onClick={() => onDay(addDays(day, -1))}>Open yesterday</Button>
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
    content = (
      <EmptyState
        message={
          restarting
            ? 'The server is restarting. Try again in a moment.'
            : 'Could not load this day.'
        }
        action={<Button onClick={() => void note.refetch()}>Retry</Button>}
      />
    );
  } else {
    const shown = note.data.text;
    // The open section in this text (a restored draft names it in its own base).
    const placed =
      editing !== null &&
      headingSections(shown).some(
        (x) => x.ordinal === editing.target.ordinal && x.line === editing.target.line,
      );
    content = (
      <>
        {editing && !placed && sectionEditor(null)}
        <DayBody
          text={shown}
          rev={note.data.rev}
          form={form}
          onAdd={openUnder}
          canAdd={online && !pending && editing === null}
          onEdit={openSection}
          canEdit={
            online && !pending && editing === null && adding === null && draftNotice === null
          }
          editor={(x) => (placed ? sectionEditor(x) : null)}
        />
      </>
    );
  }

  return (
    <OrgProvider
      lookup={lookup}
      // Links that need a sheet (a missing note) open the day as a note, where it works.
      actions={{
        onMissingRoam: () => node && onOpen(node.id),
        onMissingId: () => node && onOpen(node.id),
      }}
    >
      <div data-today={day}>
        {/* The title, and "Add to today" one tap from launch (Mason, batch 9
            review): beside the title whenever both fit on one line, else on its
            own line under it (full width on phones). */}
        <p className="type-label m-0 text-muted uppercase">{isToday ? 'Today' : 'Journal'}</p>
        <div className="mt-1 mb-4 flex flex-wrap items-center gap-x-6 gap-y-3">
          {/* min-w-fit: the title never wraps to make room for the button (the
              button wraps under it instead); it still wraps on a screen too narrow
              for it alone. */}
          <p data-day-title className="type-display m-0 min-w-fit grow text-ink">
            {journalTitle(day)}
          </p>
          <Button
            variant="primary"
            icon={<Icon name="new" size={20} />}
            onClick={openTopic}
            disabled={!online || pending || editing !== null}
            className="w-full justify-center md:w-auto md:shrink-0"
          >
            {addLabel}
          </Button>
        </div>
        <nav aria-label="Day" className="mb-6 flex flex-wrap items-center gap-2 md:flex-nowrap">
          <Button
            aria-label="Previous day"
            icon={<Icon name="back" size={20} />}
            onClick={() => onDay(addDays(day, -1))}
          />
          <Button
            onClick={() => onDay(null)}
            aria-current={isToday && date === null ? 'date' : undefined}
          >
            Today
          </Button>
          <Button
            aria-label="Next day"
            icon={<Icon name="chevron" size={20} />}
            onClick={() => onDay(addDays(day, 1))}
          />
          <input
            type="date"
            aria-label="Pick a date"
            value={day}
            required
            onChange={(e) => {
              if (e.target.value) onDay(e.target.value);
            }}
            className="min-h-11 rounded-md border border-solid border-border bg-raised px-3 type-ui text-ink"
          />
          {node && (
            <a
              href={`#/note/${encodeURIComponent(node.id)}`}
              className="inline-flex min-h-11 items-center px-2 type-ui text-accent"
            >
              Open as note
            </a>
          )}
        </nav>
        {!online && !adding && !editing && (
          <p data-why className="type-ui -mt-2 mb-6 text-muted">
            {TODAY_OFFLINE}
          </p>
        )}
        {blockedBy && (
          <p data-why className="type-ui -mt-2 mb-6 text-muted">
            {blockedBy}
          </p>
        )}
        {draftNotice && node && (
          <p role="status" className="type-ui -mt-2 mb-6 text-muted">
            {draftNotice === 'conflict' ? DAY_DRAFT_CONFLICT : DAY_DRAFT_ELSEWHERE}
          </p>
        )}
        {content}
        {form(null)}
        {isToday && props.recent && props.recent.length > 0 && (
          <div className="mt-8">
            <RowList label="Recently edited">
              {props.recent.slice(0, 3).map((n) => (
                <ListRow
                  key={n.key}
                  title={n.title}
                  type={n.type}
                  {...(n.href ? { onSelect: () => onOpen(n.key) } : {})}
                />
              ))}
            </RowList>
          </div>
        )}
      </div>
    </OrgProvider>
  );
}

/** Quiet controls on the day (Mason, 2026-12-16): muted, never accent, 44 px tap targets. */
const QUIET_PENCIL =
  'inline-flex size-11 -my-2.5 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-muted hover:text-ink disabled:cursor-default disabled:opacity-40';
const QUIET_ADD =
  'mt-2 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-transparent p-0 font-ui text-[13px] font-medium text-muted no-underline hover:text-ink disabled:cursor-default disabled:opacity-50';

/**
 * The day's text in the read view's nested sections: every heading with a
 * quiet pencil after it (its section edited in place, or the open field
 * instead), and one quiet "Add under <topic>" after each top-level topic's
 * last child.
 */
function DayBody({
  text,
  rev,
  form,
  onAdd,
  canAdd,
  onEdit,
  canEdit,
  editor,
}: {
  text: string;
  rev: string;
  form: (site: TopicSite) => ReactNode;
  onAdd: (site: TopicSite, rev: string) => void;
  canAdd: boolean;
  onEdit: (section: Section, name: string) => void;
  canEdit: boolean;
  /** The open section field in place of this section, or null. */
  editor: (section: Section) => ReactNode;
}) {
  const doc = parseOrgDocument(text);
  const heads = journalHeadings(text);
  const sections = headingSections(text);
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
            const name = topicName(doc, h);
            return (
              <button
                type="button"
                className={QUIET_PENCIL}
                aria-label={`Edit “${name}”`}
                disabled={!canEdit}
                onClick={() => onEdit(sections[h.ordinal] as Section, name)}
              >
                <Icon name="edit" size={16} />
              </button>
            );
          },
          replaceOwn: (b) => {
            const h = siteOf(b.from);
            return h ? editor(sections[h.ordinal] as Section) : null;
          },
          sectionEnd: (b) => {
            const h = siteOf(b.from);
            if (!h || h.level !== 1) return null;
            return (
              form(h) ?? (
                <button
                  type="button"
                  className={QUIET_ADD}
                  disabled={!canAdd}
                  onClick={() => onAdd(h, rev)}
                >
                  <Icon name="new" size={16} />
                  Add under {topicName(doc, h)}
                </button>
              )
            );
          },
        }}
      />
    </div>
  );
}

/** The 0-based line number at offset `at`. */
function lineOf(text: string, at: number): number {
  return (text.slice(0, at).match(/\r\n|\r|\n/gu) ?? []).length;
}

/** A topic's heading text as the read view shows it (no stars, keyword or tags). */
function topicName(
  doc: ReturnType<typeof parseOrgDocument>,
  site: { lineNo: number; line: string },
): string {
  const b = doc.blocks.find((x) => x.t === 'heading' && x.from === site.lineNo);
  return b?.t === 'heading' ? b.text : site.line.replace(/^\*+\s+/u, '');
}
