import {
  countByFilter,
  FILTER_TYPES,
  SEARCH_FILTERS,
  titleSearch,
  type NoteType,
  type SearchFilter,
} from '@org-roam-pocket/org';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import type { IndexNode, IndexSnapshot, NotesApi, SearchGroup } from '../api/client';
import { useOnline } from '../api/useOnline';
import { CREATE_NEEDS_CONNECTION } from '../editor/create-note';
import { Button } from '../components/Button';
import { Chip } from '../components/Chip';
import { EmptyState } from '../components/EmptyState';
import { ListRow, RowList } from '../components/ListRow';
import { SearchField } from '../components/SearchField';
import { SegmentedControl } from '../components/SegmentedControl';
import { TypeLabel } from '../components/TypeLabel';
import { Placeholder, WaitStatus } from '../loading/Placeholder';
import { useWait } from '../loading/useWait';
import type { NoteSummary } from '../read/lookup';
import { noteCounts } from '../read/recent';
import { relativeTime } from './relative-time';
import { Snippet } from './Snippet';
import { DEBOUNCE_MS, useFullText, type FullTextRestore } from './useFullText';

export type FindMode = 'titles' | 'text';

/** What Find remembers while the app is open (query, mode, chip). */
export interface FindState {
  query: string;
  mode: FindMode;
  filter: SearchFilter;
  /** The last results, scroll and focus target, for a return within five minutes (design 7). */
  results?: FindResultsSnapshot | null;
}

/** Find's own results snapshot (design.md decision 7, search spec "Find restores its results"). */
export interface FindResultsSnapshot {
  /** The exact query, mode and chip this snapshot answers; a mismatch discards it. */
  query: string;
  mode: FindMode;
  filter: SearchFilter;
  text?: FullTextRestore;
  /** Titles mode: how many rows (or results, under a typed query) were shown. */
  titleShown?: number;
  /** The result last opened, for focus on return (never the search field then). */
  opened?: { id: string; heading?: number };
  scroll: number;
  leftAt: number;
}

export const FIND_START: FindState = { query: '', mode: 'titles', filter: 'All' };

/** How long a results snapshot stays usable from leaving (design 7, same window as previews). */
export const FIND_RESULTS_TTL_MS = 5 * 60 * 1000;

const MODES = [
  { value: 'titles', label: 'Titles' },
  { value: 'text', label: 'Full text' },
] as const;

const PLACEHOLDERS: Record<FindMode, string> = {
  titles: 'Search titles and aliases',
  text: 'Search note text',
};

/** Title results shown at first and added by each "Show more" (like full text's pages). */
export const TITLE_PAGE = 50;

/** Nouns for the A–Z header, singular and plural. */
const NOUNS: Record<NoteType, [string, string]> = {
  person: ['person', 'people'],
  moc: ['map', 'maps'],
  note: ['note', 'notes'],
  literature: ['book', 'books'],
  journal: ['journal entry', 'journal entries'],
};

export const CREATE_LATER = 'Creating notes arrives in a later build.';
export const NEEDS_CONNECTION = 'Full-text search needs a connection.';
/** The titles no-match's second line (C24). */
export const NO_MATCH_HINT = 'Try the full text, or make it a note.';

function counted(n: number, [one, many]: [string, string]): string {
  return `${n} ${n === 1 ? one : many}`;
}

const SEARCHING = 'Searching…';
const LOADING_NOTES = 'Loading notes…';
const TOO_SHORT = 'Type at least two letters to search note text.';

/** The status line for the titles side: a count, an empty state or the index state. */
function titlesAnnouncement(
  index: IndexSnapshot | null,
  indexError: boolean,
  query: string,
  filter: SearchFilter,
  results: number,
): string {
  if (!index) return indexError ? 'Could not load the note list.' : LOADING_NOTES;
  if (!query && filter === 'All') return '';
  if (!query) {
    const noun = NOUNS[FILTER_TYPES[filter as Exclude<SearchFilter, 'All'>]];
    return results === 0 ? `No ${noun[1]} yet.` : `${counted(results, noun)} · A–Z`;
  }
  return results === 0
    ? `No titles or aliases match “${query}”`
    : counted(results, ['title', 'titles']);
}

/** The status line for settled full-text results under the current chip. */
function textAnnouncement(groups: SearchGroup[], total: number, filter: SearchFilter): string {
  const all = counted(total, ['note', 'notes']);
  if (filter === 'All') return all;
  const type = FILTER_TYPES[filter];
  const shown = groups.filter((g) => g.type === type).length;
  return shown === 0
    ? `${all} · No ${NOUNS[type][1]} in the results so far.`
    : `${all} · ${counted(shown, NOUNS[type])} shown`;
}

interface FindScreenProps {
  api: NotesApi;
  /** The index snapshot the shell holds (titles search it on the device). */
  index: IndexSnapshot | null;
  /** The snapshot request failed (and none is loaded). */
  indexError?: boolean;
  onRetryIndex?: () => void;
  /** The Recent rows (search spec, "Recent notes by default"). */
  recent: readonly NoteSummary[];
  /** Opens a note, at its nth heading when `heading` is given. */
  onOpen: (id: string, heading?: number) => void;
  /** State to start from (Find kept while a note is open). */
  initial?: FindState;
  onStateChange?: (state: FindState) => void;
  /** "Create note “q”": template choice with the query as the title (batch 8). */
  onCreate?: (title: string) => void;
}

/**
 * Find (search spec, task 5.3): one field, a Titles/Full text switch, type
 * chips with counts, Recent and per-type A–Z lists before a query, instant
 * title and alias results on the device, and server full-text results grouped
 * by note. Read-only: it only issues GET requests.
 */
export function FindScreen({
  api,
  index,
  indexError = false,
  onRetryIndex,
  recent,
  onOpen,
  initial = FIND_START,
  onStateChange,
  onCreate,
}: FindScreenProps) {
  const [state, setState] = useState<FindState>(initial);
  const { query, mode, filter } = state;
  const update = (patch: Partial<FindState>) => setState((s) => ({ ...s, ...patch }));
  // The results snapshot (design 7, tasks.md 8.1-8.3): read once, at mount,
  // so a result bound to a query, mode or chip the user has since changed
  // never applies late. Five minutes from leaving, like session previews.
  const [restored] = useState<FindResultsSnapshot | null>(() => {
    const r = initial.results;
    if (!r) return null;
    if (r.query !== initial.query || r.mode !== initial.mode || r.filter !== initial.filter) {
      return null;
    }
    if (Date.now() - r.leftAt > FIND_RESULTS_TTL_MS) return null;
    return r;
  });
  // The empty-state mode shortcuts remove their own button: keep focus in the field.
  const fieldBox = useRef<HTMLDivElement>(null);
  const switchMode = (m: FindMode) => {
    update({ mode: m });
    fieldBox.current?.querySelector('input')?.focus();
  };
  useEffect(() => {
    onStateChange?.(state);
  }, [state, onStateChange]);

  const online = useOnline();
  const q = query.trim();
  const nodes = index?.nodes;
  // Full text with a query neither shows title results nor counts them: skip the ranking.
  const needsTitles = mode === 'titles' || q === '';
  const titles = useMemo(
    // `now`: `today` / `yesterday` find journal days (review decision 53).
    () => (nodes && needsTitles ? titleSearch(nodes, q, filter, { now: new Date() }) : null),
    [nodes, needsTitles, q, filter],
  );
  // Offline too (batch 11): the API answers from this device's copy of the notes.
  const textOn = mode === 'text' && q !== '';
  const textRestore = restored?.text && restored.text.query === q ? restored.text : null;
  const { result: text, showMore, retry, retryCheck } = useFullText(api, q, textOn, textRestore);
  // tasks.md 3.7: the one wait clock for "Searching…", covering every state
  // FindScreen itself treats as still searching (below), keyed by the query.
  const searching =
    textOn &&
    (text.state === 'loading' ||
      text.state === 'idle' ||
      (text.state === 'ready' && text.total === 0 && text.query !== q));
  const searchWait = useWait(searching, q);

  // Focus and scroll restore, and the results snapshot (design 7, tasks.md
  // 8.1-8.3): the result last opened and the live scroll position are
  // tracked continuously, so the snapshot taken on unmount reflects the
  // very last state, not a stale one.
  const openedRef = useRef<{ id: string; heading?: number } | null>(restored?.opened ?? null);
  const openResult = (...args: Parameters<typeof onOpen>) => {
    const [id, heading] = args;
    openedRef.current = heading !== undefined ? { id, heading } : { id };
    onOpen(...args);
  };
  const titleShownRef = useRef<number | null>(restored?.titleShown ?? null);
  const scrollRef = useRef(restored?.scroll ?? 0);
  useEffect(() => {
    const onScroll = () => {
      scrollRef.current = window.scrollY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const stateRef = useRef(state);
  const textRef = useRef(text);
  useEffect(() => {
    stateRef.current = state;
    textRef.current = text;
  });
  useEffect(
    () => () => {
      const s = stateRef.current;
      const t = textRef.current;
      const snapshot: FindResultsSnapshot = {
        query: s.query,
        mode: s.mode,
        filter: s.filter,
        scroll: scrollRef.current,
        leftAt: Date.now(),
        ...(s.mode === 'text' && t.state === 'ready'
          ? {
              text: {
                query: t.query,
                rev: t.rev,
                total: t.total,
                groups: t.groups,
                ...(t.fromCache ? { fromCache: t.fromCache } : {}),
              },
            }
          : {}),
        ...(titleShownRef.current !== null ? { titleShown: titleShownRef.current } : {}),
        ...(openedRef.current ? { opened: openedRef.current } : {}),
      };
      onStateChange?.({ ...s, results: snapshot });
    },
    // Left once, on unmount; the refs above are read for their live value then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  // Applied once, at mount, before paint: scroll never visibly jumps, and
  // the field never steals focus back from the restored result (search
  // spec "Find restores its results"; `autoFocus` below is off to match).
  useLayoutEffect(() => {
    if (!restored) return;
    window.scrollTo(0, restored.scroll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Focus follows separately, retried on every render until the opened
  // result's row actually exists in the DOM (the index, or the check for a
  // restored full-text snapshot, can still be loading on the first paint).
  const focusAppliedRef = useRef(false);
  useEffect(() => {
    if (!restored?.opened || focusAppliedRef.current) return;
    const key =
      restored.opened.heading !== undefined
        ? `${restored.opened.id}:${restored.opened.heading}`
        : restored.opened.id;
    const rows = document.querySelectorAll<HTMLElement>('[data-result-id]');
    const el = [...rows].find((r) => r.dataset.resultId === key);
    if (!el) return;
    focusAppliedRef.current = true;
    el.focus({ preventScroll: true });
  });
  // A Show more whose page came back empty (a rebuild removed every match)
  // unmounts the results and the trigger with them: if focus went with it,
  // put it back in the field. Kept here because the results list unmounts.
  const paging = useRef<string | null>(null);
  const moreFor = () => {
    paging.current = q;
    showMore();
  };
  useEffect(() => {
    const p = paging.current;
    if (p === null) return;
    if (p === q && text.state === 'ready' && text.more === 'loading') return;
    paging.current = null;
    if (p !== q || text.state !== 'ready' || text.total !== 0) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    fieldBox.current?.querySelector('input')?.focus();
  }, [text, q]);

  // Counts follow the current query: title matches, or in full text the loaded groups.
  let counts: Record<SearchFilter, number> | null = titles?.counts ?? null;
  if (mode === 'text' && q) counts = text.state === 'ready' ? countByFilter(text.groups) : null;

  let body: ReactNode;
  // What the one persistent status region says once the screen settles.
  let announce: string;
  // A title query with no matches, which each further keystroke would reword.
  let typedNoMatch = false;
  if (!q || mode === 'titles') {
    announce = titlesAnnouncement(index, indexError, q, filter, titles?.results.length ?? 0);
    typedNoMatch = index !== null && q !== '' && titles?.results.length === 0;
    body = (
      <TitlesBody
        index={index}
        indexError={indexError}
        {...(onRetryIndex
          ? {
              onRetryIndex: () => {
                onRetryIndex();
                // The button under the tap unmounts when the index
                // succeeds; keep focus in the field, not lost to <body>.
                fieldBox.current?.querySelector('input')?.focus();
              },
            }
          : {})}
        query={q}
        filter={filter}
        results={titles?.results ?? []}
        allCount={titles?.counts.All ?? 0}
        recent={recent}
        onOpen={openResult}
        onFullText={() => switchMode('text')}
        {...(onCreate ? { onCreate } : {})}
        {...(mode === 'titles' && restored?.titleShown !== undefined
          ? { initialShown: restored.titleShown }
          : {})}
        onShownChange={(n) => {
          titleShownRef.current = n;
        }}
      />
    );
  } else if (text.state === 'error' && text.notCached) {
    announce = NEEDS_CONNECTION;
    body = (
      <EmptyState
        message={NEEDS_CONNECTION}
        detail="Title search works offline."
        action={<Button onClick={() => switchMode('titles')}>Search titles</Button>}
      />
    );
  } else if (text.state === 'too-short') {
    announce = TOO_SHORT;
    body = <p className="type-ui m-0 mt-6 text-muted">{TOO_SHORT}</p>;
  } else if (
    text.state === 'loading' ||
    text.state === 'idle' ||
    // An earlier query found nothing: say nothing about this one until it is answered.
    (text.state === 'ready' && text.total === 0 && text.query !== q)
  ) {
    // Announced only at 2s (WaitStatus below); the general live region here
    // would otherwise speak it at once, under the quiet window (AC1).
    announce = '';
    body = (
      <>
        {searchWait !== 'quiet' && <Placeholder variant="results" />}
        <WaitStatus show={searchWait === 'status'} text={SEARCHING} />
      </>
    );
  } else if (text.state === 'error') {
    announce = text.unavailable
      ? 'Full-text search is not available right now.'
      : 'Full-text search failed.';
    body = (
      <EmptyState
        message={announce}
        detail="Check the connection and try again. Title search still works."
        action={
          <Button
            onClick={() => {
              retry();
              // The button it was on unmounts; keep focus in the field
              // rather than losing it to <body> (loading-feedback spec).
              fieldBox.current?.querySelector('input')?.focus();
            }}
          >
            Retry
          </Button>
        }
      />
    );
  } else if (text.total === 0) {
    announce = `No notes mention “${q}”`;
    body = (
      <EmptyState
        message={`No notes mention “${q}”`}
        action={<CreateNote query={q} {...(onCreate ? { onCreate } : {})} />}
      />
    );
  } else {
    announce = text.query !== q ? SEARCHING : textAnnouncement(text.groups, text.total, filter);
    body = (
      <>
        {text.checkFailed && (
          <p
            role="alert"
            data-find-check-failed
            className="type-ui m-0 mt-3 text-center text-status-error"
          >
            Could not refresh results.
            <Button
              variant="quiet"
              className="ml-2 -my-2"
              onClick={() => {
                retryCheck();
                // Same reason as the full-text Retry above: the button
                // under the tap unmounts, so claim the field first.
                fieldBox.current?.querySelector('input')?.focus();
              }}
            >
              Retry
            </Button>
          </p>
        )}
        <TextResults
          groups={text.groups}
          total={text.total}
          filter={filter}
          query={q}
          stale={text.query !== q}
          more={text.more}
          onMore={moreFor}
          onOpen={openResult}
        />
      </>
    );
  }

  const spoken = useQuietAnnouncement(announce, typedNoMatch, `${mode}\u0000${filter}`);

  return (
    <div data-find>
      <search aria-label="Find notes">
        <div ref={fieldBox}>
          <SearchField
            value={query}
            onChange={(v) => update({ query: v })}
            label={PLACEHOLDERS[mode]}
            autoFocus={!restored}
          />
        </div>
        <div className="mt-3">
          <SegmentedControl
            label="Search in"
            options={MODES}
            value={mode}
            onChange={(m) => update({ mode: m })}
          />
        </div>
        <div
          role="group"
          aria-label="Note type"
          data-chips
          className="-mx-4 mt-2 flex flex-nowrap gap-x-2 overflow-x-auto px-4 whitespace-nowrap [scrollbar-width:none] *:shrink-0 lg:mx-0 lg:px-0"
        >
          {SEARCH_FILTERS.map((f) => (
            <Chip
              key={f}
              selected={filter === f}
              onToggle={() => update({ filter: f })}
              {...(counts ? { count: counts[f] } : {})}
            >
              {f}
            </Chip>
          ))}
        </div>
      </search>
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {spoken}
      </p>
      {mode === 'text' && q !== '' && text.state === 'ready' && text.fromCache && (
        <p data-from-cache className="type-ui m-0 mt-2 text-muted">
          From cache · updated {relativeTime(new Date(text.fromCache), new Date())}
        </p>
      )}
      {!online && mode === 'titles' && index && (
        <p data-from-cache className="type-ui m-0 mt-2 text-muted">
          From cache · updated {relativeTime(new Date(index.builtAt), new Date())}
        </p>
      )}
      {body}
    </div>
  );
}

/**
 * The status line's text. Typing on past a title query with no matches waits
 * for a pause (DEBOUNCE_MS) before rewording the message, so a screen reader
 * hears one announcement rather than one per keystroke; a pending one is
 * replaced by the next keystroke and dropped by a mode or chip change
 * (`context`), whose own line is announced at once.
 */
function useQuietAnnouncement(text: string, quiet: boolean, context: string): string {
  const [spoken, setSpoken] = useState({ text, context });
  const defer = quiet && spoken.context === context && spoken.text !== text;
  if (!defer && (spoken.text !== text || spoken.context !== context)) {
    setSpoken({ text, context });
  }
  useEffect(() => {
    if (!defer) return;
    const t = setTimeout(() => setSpoken({ text, context }), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [defer, text, context]);
  return defer ? spoken.text : text;
}

/**
 * "Create note “q”" (search "Create from search"): opens the template choice
 * with the query as the title (review decision 13, batch 8). Offline it is
 * disabled with "Creating notes needs a connection".
 */
function CreateNote({
  query,
  onCreate,
  primary = false,
}: {
  query: string;
  onCreate?: (title: string) => void;
  /** The titles no-match's main action: primary and full width (C24). */
  primary?: boolean;
}) {
  const reason = useId();
  const online = useOnline();
  const why = !onCreate ? CREATE_LATER : online ? null : CREATE_NEEDS_CONNECTION;
  return (
    <div className="flex flex-col items-start">
      <Button
        variant={primary ? 'primary' : 'secondary'}
        block={primary}
        className="wrap-anywhere"
        disabled={why !== null}
        aria-describedby={why ? reason : undefined}
        onClick={() => onCreate?.(query)}
      >
        Create note “{query}”
      </Button>
      {why && (
        <p id={reason} className="type-ui m-0 mt-1.5 text-muted">
          {why}
        </p>
      )}
    </div>
  );
}

/** A list with a header line: label on the left, an optional note on the right (`Sort: name`). */
function ResultList({
  label,
  aside,
  busy = false,
  listRef,
  children,
}: {
  label: string;
  aside?: string;
  busy?: boolean;
  listRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  return (
    <section ref={listRef} className="mt-6" aria-busy={busy || undefined}>
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <h2 className="type-label m-0 text-muted uppercase">{label}</h2>
        {aside && <span className="type-label text-muted">{aside}</span>}
      </div>
      <ul className="m-0 list-none border-0 border-t border-solid border-border p-0">{children}</ul>
    </section>
  );
}

/**
 * "Show more": stays focusable while its page loads (aria-disabled, so a
 * keyboard user keeps their place) and ignores activation meanwhile.
 */
function ShowMore({
  onClick,
  busy = false,
  inactive = false,
}: {
  onClick: () => void;
  busy?: boolean;
  /** Not available now (results for an earlier query); not a page loading. */
  inactive?: boolean;
}) {
  const off = busy || inactive;
  // tasks.md 3.7: the label itself waits (AC1); the row acts once at once
  // (aria-disabled below, unconditional on `busy`), never a second tap.
  const wait = useWait(busy, 'show-more');
  return (
    <div data-show-more className="mt-3 flex justify-center">
      <Button
        onClick={() => {
          if (!off) onClick();
        }}
        aria-disabled={off || undefined}
        className={off ? 'cursor-not-allowed opacity-50' : ''}
      >
        {busy && wait !== 'quiet' ? 'Loading…' : 'Show more'}
      </Button>
    </div>
  );
}

/**
 * Focus after a keyboard "Show more": once the page has rendered, the first
 * result it added takes focus, so tabbing carries on through the new rows; a
 * page that added no visible row focuses the list heading. Only when focus was
 * still on the trigger (or lost with it); a failed page, or a new query or
 * chip, drops the intent. `count` is the visible rows; `busy` a page loading.
 */
function useShowMoreFocus(count: number, busy: boolean, failed: boolean, resetKey: string) {
  const list = useRef<HTMLElement>(null);
  const pending = useRef<{ from: number; key: string } | null>(null);
  useEffect(() => {
    const p = pending.current;
    if (!p) return;
    if (p.key !== resetKey || failed) {
      pending.current = null;
      return;
    }
    if (busy) return;
    pending.current = null;
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest('[data-show-more]')) return;
    const added = list.current?.querySelectorAll(':scope > ul > li')[p.from];
    const target =
      count > p.from
        ? added?.querySelector<HTMLElement>('button')
        : list.current?.querySelector('h2');
    if (!target) return;
    if (!target.matches('button') && !target.hasAttribute('tabindex')) {
      target.setAttribute('tabindex', '-1');
    }
    target.focus();
  }, [count, busy, failed, resetKey]);
  const mark = () => {
    pending.current = { from: count, key: resetKey };
  };
  return { list, mark };
}

interface TitlesBodyProps {
  index: IndexSnapshot | null;
  indexError: boolean;
  onRetryIndex?: () => void;
  query: string;
  filter: SearchFilter;
  results: { node: IndexNode; field: 'title' | 'alias'; alias?: string }[];
  allCount: number;
  recent: readonly NoteSummary[];
  onOpen: (id: string) => void;
  onFullText: () => void;
  onCreate?: (title: string) => void;
  /** How many rows were shown at the point of a restore (task 8.1), else the first page. */
  initialShown?: number;
  /** Reports the live shown count, for the snapshot taken on leaving (task 8.1). */
  onShownChange?: (n: number) => void;
}

/** Recent, a type's A–Z list, or title and alias results: all from the device. */
function TitlesBody({
  index,
  indexError,
  onRetryIndex,
  query,
  filter,
  results,
  allCount,
  recent,
  onOpen,
  onFullText,
  onCreate,
  initialShown,
  onShownChange,
}: TitlesBodyProps) {
  const key = `${filter}\u0000${query}`;
  const [shown, setShown] = useState({ key, n: initialShown ?? TITLE_PAGE });
  if (shown.key !== key) setShown({ key, n: TITLE_PAGE });
  useEffect(() => onShownChange?.(shown.n), [shown.n, onShownChange]);
  const fileTitles = useMemo(
    () => new Map(index?.nodes.filter((n) => n.level === 0).map((n) => [n.file, n.title]) ?? []),
    [index],
  );
  const pageFocus = useShowMoreFocus(
    query ? Math.min(shown.n, results.length) : results.length,
    false,
    false,
    key,
  );

  if (!index) {
    if (!indexError) {
      return <p className="type-ui m-0 mt-6 text-muted">{LOADING_NOTES}</p>;
    }
    return (
      <div className="mt-6">
        <EmptyState
          message="Could not load the note list."
          detail="Check the connection and try again."
          {...(onRetryIndex ? { action: <Button onClick={onRetryIndex}>Retry</Button> } : {})}
        />
      </div>
    );
  }

  if (!query && filter === 'All') {
    if (recent.length === 0) {
      return (
        <div className="mt-6">
          <EmptyState
            message="No notes yet."
            detail="Notes appear here once the repository has some."
          />
        </div>
      );
    }
    return (
      <RowList label="Recent">
        {recent.map((n) => (
          <ListRow
            key={n.key}
            title={n.title}
            type={n.type}
            {...(n.detail ? { detail: n.detail } : {})}
            {...(n.href ? { onSelect: () => onOpen(n.key), resultId: n.key } : {})}
          />
        ))}
      </RowList>
    );
  }

  // A type with an empty query lists all of it (A–Z); typed queries come in pages.
  const visible = query ? results.slice(0, shown.n) : results;
  // Only a type's A–Z rows show counts (built once per snapshot, shared with Recent).
  const counts = query ? null : noteCounts(index);
  const rows = visible.map(({ node, field, alias }) => {
    const parts: string[] = [];
    if (counts) parts.push(counts(node));
    if (field === 'alias' && alias !== undefined) parts.push(`aka ${alias}`);
    if (node.level > 0) parts.push(`in ${fileTitles.get(node.file) ?? node.file}`);
    return (
      <ListRow
        key={node.id}
        title={node.title || 'Untitled'}
        type={node.type}
        {...(parts.length ? { detail: parts.join(' · ') } : {})}
        onSelect={() => onOpen(node.id)}
        resultId={node.id}
      />
    );
  });
  const more =
    visible.length < results.length ? (
      <ShowMore
        onClick={() => {
          pageFocus.mark();
          setShown({ key, n: shown.n + TITLE_PAGE });
        }}
      />
    ) : null;

  if (!query) {
    // A type with an empty query: every node of that type A to Z.
    const noun = NOUNS[FILTER_TYPES[filter as Exclude<SearchFilter, 'All'>]];
    if (results.length === 0) {
      return (
        <div className="mt-6">
          <EmptyState message={`No ${noun[1]} yet.`} />
        </div>
      );
    }
    return (
      <>
        <ResultList
          label={`${counted(results.length, noun)} · A–Z`}
          aside="Sort: name"
          listRef={pageFocus.list}
        >
          {rows}
        </ResultList>
        {more}
      </>
    );
  }

  if (results.length === 0) {
    return (
      <div className="mt-6">
        <EmptyState
          message={`No titles or aliases match “${query}”`}
          detail={
            filter !== 'All' && allCount > 0
              ? `Other types have ${counted(allCount, ['match', 'matches'])}: choose All.`
              : NO_MATCH_HINT
          }
          action={
            // Search full text (secondary) first, Create note (primary) second,
            // both full-width pills (C24, Mason's decision 2026-12-17).
            <div className="flex flex-col gap-(--space-2)">
              <Button block className="wrap-anywhere" onClick={onFullText}>
                Search full text for “{query}”
              </Button>
              <CreateNote query={query} primary {...(onCreate ? { onCreate } : {})} />
            </div>
          }
        />
      </div>
    );
  }
  return (
    <>
      <ResultList label={counted(results.length, ['title', 'titles'])} listRef={pageFocus.list}>
        {rows}
      </ResultList>
      {more}
    </>
  );
}

interface TextResultsProps {
  groups: SearchGroup[];
  total: number;
  filter: SearchFilter;
  /** The query in the field (a new one drops a pending Show more focus). */
  query: string;
  /** The results answer an earlier query; the new one is on its way. */
  stale: boolean;
  more: 'idle' | 'loading' | 'error';
  onMore: () => void;
  onOpen: (id: string, heading?: number) => void;
}

/** Full-text results grouped by note: the note opens, a snippet opens its heading. */
function TextResults({
  groups,
  total,
  filter,
  query,
  stale,
  more,
  onMore,
  onOpen,
}: TextResultsProps) {
  const type = filter === 'All' ? null : FILTER_TYPES[filter];
  const shown = type ? groups.filter((g) => g.type === type) : groups;
  const pageFocus = useShowMoreFocus(
    shown.length,
    more === 'loading',
    more === 'error',
    `${filter}\u0000${query}`,
  );
  return (
    <>
      <ResultList label={counted(total, ['note', 'notes'])} busy={stale} listRef={pageFocus.list}>
        {shown.map((g) => (
          <li
            key={g.id}
            data-result-group
            className="list-none border-0 border-b border-solid border-border py-1.5"
          >
            <button
              type="button"
              onClick={() => onOpen(g.id)}
              data-result-id={g.id}
              className="flex min-h-11 w-full cursor-pointer flex-col items-start gap-0.5 rounded-md border-0 bg-transparent px-1 py-1.5 text-left hover:bg-sunken"
            >
              <TypeLabel type={g.type} />
              <span className="font-reading fs-17 leading-snug text-ink">
                {g.title || 'Untitled'}
              </span>
            </button>
            <ul className="m-0 list-none p-0">
              {g.hits.map((h, i) => (
                <li key={`${h.headingIx}-${i}`} className="list-none">
                  <button
                    type="button"
                    data-snippet
                    data-result-id={`${g.id}:${h.headingIx}`}
                    onClick={() => onOpen(g.id, h.headingIx >= 0 ? h.headingIx : undefined)}
                    className="flex min-h-11 w-full cursor-pointer flex-col items-start gap-0.5 rounded-md border-0 bg-transparent py-1.5 pr-1 pl-3 text-left hover:bg-sunken"
                  >
                    {h.heading && <span className="type-label text-muted">{h.heading}</span>}
                    <Snippet segments={h.snippet} />
                  </button>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ResultList>
      {shown.length === 0 && (
        <div className="mt-3">
          <EmptyState
            message={`No ${NOUNS[type ?? 'note'][1]} in the results so far.`}
            {...(groups.length < total ? { detail: 'Show more to load further results.' } : {})}
          />
        </div>
      )}
      {more === 'error' && (
        <p role="alert" className="type-ui m-0 mt-3 text-center text-status-error">
          Could not load more results.
        </p>
      )}
      {groups.length < total && (
        <ShowMore
          onClick={() => {
            pageFocus.mark();
            onMore();
          }}
          busy={more === 'loading'}
          inactive={stale}
        />
      )}
    </>
  );
}
