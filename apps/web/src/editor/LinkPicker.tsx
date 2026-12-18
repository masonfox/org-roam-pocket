import { linkIdOf, SEARCH_FILTERS, type NoteType, type SearchFilter } from '@org-roam-pocket/org';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import type { IndexNode } from '../api/client';
import { useOnline } from '../api/useOnline';
import { Button } from '../components/Button';
import { Chip } from '../components/Chip';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/icons';
import { Sheet, type SheetAnchor } from '../components/Sheet';
import { TypeLabel } from '../components/TypeLabel';
// keyboard.ts, not AccessoryBar: the MOC picker (batch 12) loads without CodeMirror.
import { useBarBottom } from './keyboard';
import {
  CREATE_FAILED,
  CREATE_NEEDS_CONNECTION,
  createNoteStub,
  type CreateNoteHandler,
} from './create-note';
import type { LinkTarget } from './link-insert';
import { chipType, PICKER_PAGE, pickerNodes, pickerResults, type PickerRow } from './picker-model';

export const RECENT_AND_RELATED = 'Recent and related';
export const LOADING_NOTES = 'Loading notes…';
/** Find's wording for a failed note list (FindScreen TitlesBody). */
export const INDEX_FAILED = 'Could not load the note list.';
export const INDEX_FAILED_DETAIL = 'Check the connection and try again.';
export const NO_RELATED = 'Nothing recent or related yet. Type to search titles and aliases.';

/** Plural nouns for a chip's A–Z header and empty state. */
const NOUNS: Record<NoteType, [string, string]> = {
  person: ['person', 'people'],
  moc: ['map', 'maps'],
  note: ['note', 'notes'],
  literature: ['book', 'books'],
  journal: ['journal entry', 'journal entries'],
};

const counted = (n: number, [one, many]: [string, string]) => `${n} ${n === 1 ? one : many}`;

export interface LinkPickerProps {
  open: boolean;
  /** The text typed after `[[` when `[[` opened the picker (spec: its initial query). */
  initialQuery?: string;
  /** Wide screens: the cursor's line box, so the popover sits at the cursor. */
  anchor?: SheetAnchor | null;
  /** The index snapshot's nodes; null while it loads (or after it failed). */
  nodes: readonly IndexNode[] | null;
  /** The snapshot request failed: say so and offer Retry (as Find does). */
  indexError?: boolean;
  onRetryIndex?: () => void;
  /** "Recent and related" rows, worked out when the picker opened. */
  related: readonly PickerRow[];
  /** The note being edited: left out of the results (its heading nodes stay). */
  noteId?: string;
  /** Device-local now when the picker opened: `today` / `yesterday` find journal days. */
  now?: Date;
  /** Note creation (batch 8); the default stub says it arrives in batch 8. */
  createNote?: CreateNoteHandler;
  onPick: (target: LinkTarget) => void;
  onClose: () => void;
  /**
   * Batch 12, the MOC picker: the sheet's title (default "Insert link"), the
   * notes offered (default all), the empty-query header in place of "Recent
   * and related", no "Create note" row and no type chips, and the picked
   * node itself instead of a link target.
   */
  title?: string;
  only?: (node: IndexNode) => boolean;
  relatedLabel?: string;
  allowCreate?: boolean;
  chips?: boolean;
  onPickNode?: (node: IndexNode) => void;
}

/**
 * The link picker (task 7.1): a bottom sheet with a grab handle on phones, a
 * popover at the cursor (or a dialog) from 768px up. A search field (focused
 * on open), the type chips, "Recent and related" before a query, and title and
 * alias results (batch 5's ranking) as the user types, with `aka <alias>`
 * under a row that matched through an alias (Find's wording). "Create note"
 * is offered when nothing matches, and below the results unless a result's
 * title is the query (case ignored). Arrow keys move through the rows
 * and Enter picks; Escape, the close button or the backdrop cancel without
 * touching the note.
 */
export function LinkPicker({
  open,
  initialQuery = '',
  anchor = null,
  nodes,
  indexError = false,
  onRetryIndex,
  related,
  noteId,
  now,
  createNote = createNoteStub,
  onPick,
  onClose,
  title = 'Insert link',
  only,
  relatedLabel = RECENT_AND_RELATED,
  allowCreate = true,
  chips = true,
  onPickNode,
}: LinkPickerProps) {
  const offered = useMemo(() => (nodes && only ? nodes.filter(only) : nodes), [nodes, only]);
  // On a phone the field's keyboard covers the page bottom: the sheet sits on it.
  const keyboard = useBarBottom();
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      adaptive
      anchor={anchor}
      keyboardInset={keyboard}
      ownScroll
    >
      {/* Remounted on each open so the field starts from the initial query. */}
      {open && (
        <PickerBody
          initialQuery={initialQuery}
          nodes={offered}
          indexError={indexError}
          {...(onRetryIndex ? { onRetryIndex } : {})}
          related={related}
          {...(noteId !== undefined ? { noteId } : {})}
          {...(now ? { now } : {})}
          createNote={createNote}
          onPick={onPick}
          relatedLabel={relatedLabel}
          allowCreate={allowCreate}
          chips={chips}
          {...(onPickNode ? { onPickNode } : {})}
        />
      )}
    </Sheet>
  );
}

/**
 * Scroll every scrolling box between `row` and `stop` (innermost first) just
 * enough to show `row`: the results, and in a window too short for the whole
 * picker the sheet or popover content too. A box that does not overflow is left
 * alone, so at ordinary sizes the field and chips never move.
 */
function revealRow(row: HTMLElement, stop: HTMLElement): void {
  for (let box = row.parentElement; box && box !== stop; box = box.parentElement) {
    if (box.scrollHeight <= box.clientHeight) continue;
    const overflowY = getComputedStyle(box).overflowY;
    if (overflowY !== 'auto' && overflowY !== 'scroll') continue;
    const view = box.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    if (r.top < view.top) box.scrollTop -= view.top - r.top;
    else if (r.bottom > view.bottom) box.scrollTop += r.bottom - view.bottom;
  }
}

type CreateState =
  { state: 'idle' } | { state: 'pending' } | { state: 'message'; text: string; for: string };

function PickerBody({
  initialQuery,
  nodes,
  indexError = false,
  onRetryIndex,
  related,
  noteId,
  now,
  createNote,
  onPick,
  relatedLabel,
  allowCreate,
  chips,
  onPickNode,
}: Required<
  Pick<
    LinkPickerProps,
    'initialQuery' | 'related' | 'createNote' | 'onPick' | 'relatedLabel' | 'allowCreate' | 'chips'
  >
> &
  Pick<
    LinkPickerProps,
    'nodes' | 'indexError' | 'onRetryIndex' | 'noteId' | 'now' | 'onPickNode'
  >) {
  const [query, setQuery] = useState(initialQuery);
  const [filter, setFilter] = useState<SearchFilter>('All');
  const [active, setActive] = useState({ key: '', i: 0 });
  const [shown, setShown] = useState({ key: '', n: PICKER_PAGE });
  const [create, setCreate] = useState<CreateState>({ state: 'idle' });
  const online = useOnline();
  const id = useId();
  /** The active row moved by keyboard: scroll it into view. */
  const revealActive = useRef(false);
  /** This picker session is still open (the body unmounts when the picker closes). */
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const input = useRef<HTMLInputElement>(null);
  /** The results' own scroll container: the field and chips above it never scroll away. */
  const results = useRef<HTMLDivElement>(null);
  const q = query.trim();
  const key = `${filter}\u0000${q}`;
  // Every change of query or type (back to an earlier one, or clearing the
  // field, too) makes the first row active again, as the results scroll back
  // to the top below: Enter never picks a row scrolled out of sight.
  if (active.key !== key) setActive({ key, i: 0 });

  // The edited note itself is never offered (review decision 57).
  const searchable = useMemo(() => (nodes ? pickerNodes(nodes, noteId) : null), [nodes, noteId]);
  const result = useMemo(
    () =>
      searchable
        ? pickerResults(searchable, q, filter, now ? { now } : {})
        : { rows: [], allCount: 0, exactTitle: false },
    [searchable, q, filter, now],
  );
  const fileTitles = useMemo(
    () => new Map(nodes?.filter((n) => n.level === 0).map((n) => [n.file, n.title]) ?? []),
    [nodes],
  );

  const showRelated = q === '' && filter === 'All';
  const type = chipType(filter);
  let rows: readonly PickerRow[];
  let more = false;
  if (showRelated) {
    rows = related;
  } else {
    const n = shown.key === key ? shown.n : PICKER_PAGE;
    rows = result.rows.slice(0, n);
    more = rows.length < result.rows.length;
  }
  const activeIx = Math.min(active.i, Math.max(0, rows.length - 1));
  const noMatch = nodes !== null && q !== '' && rows.length === 0;
  // Also below the results, unless one of them already has this exact title.
  const offerCreate =
    allowCreate && (noMatch || (nodes !== null && q !== '' && !showRelated && !result.exactTitle));

  let label: string;
  if (showRelated) label = relatedLabel;
  else if (q === '' && type) label = `${counted(result.rows.length, NOUNS[type])} · A–Z`;
  else label = counted(result.rows.length, ['title', 'titles']);

  // A journal day is always described by its title (journal-today "Journal
  // link target"), also when the query matched an alias it has (batch 9).
  // A journal day is linked by its date, whatever its file's ID (Q108).
  const pick = (row: PickerRow) =>
    onPickNode
      ? onPickNode(row.node)
      : onPick({
          id: linkIdOf(row.node),
          description: row.node.type === 'journal' ? row.node.title : (row.alias ?? row.node.title),
        });

  const canCreate = online && create.state !== 'pending';
  const startCreate = () => {
    if (!canCreate) return;
    const title = q;
    setCreate({ state: 'pending' });
    createNote(title).then(
      (r) => {
        // This picker was dismissed (or replaced by a new one) meanwhile: a
        // late result must not insert into, or close, anything.
        if (!alive.current) return;
        if (r.kind === 'created') {
          onPick({ id: r.id, description: r.title });
          return;
        }
        setCreate(
          r.kind === 'unavailable'
            ? { state: 'message', text: r.message, for: title }
            : { state: 'idle' },
        );
        input.current?.focus();
      },
      () => {
        if (!alive.current) return;
        setCreate({ state: 'message', text: CREATE_FAILED, for: title });
        input.current?.focus();
      },
    );
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // An IME composition (Japanese, Chinese, …) owns Enter and the arrows.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (rows.length === 0) return;
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive({ key, i: (activeIx + step + rows.length) % rows.length });
      revealActive.current = true;
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const row = rows[activeIx];
      if (row) pick(row);
      else if (offerCreate) startCreate();
    }
  };

  const optionId = (i: number) => `${id}-opt-${i}`;
  // Keyboard navigation keeps the highlighted row visible: in the results and,
  // in a very short window, in the scrolling sheet or popover content too.
  useEffect(() => {
    if (!revealActive.current) return;
    revealActive.current = false;
    const row = document.getElementById(`${id}-opt-${activeIx}`);
    const dialog = row?.closest('dialog');
    if (row && dialog) revealRow(row, dialog);
  }, [activeIx, id]);
  // A new query or type starts at the top, where the active (first) row is
  // (the active index is reset with it, above).
  useLayoutEffect(() => {
    if (results.current) results.current.scrollTop = 0;
  }, [key]);
  const listId = `${id}-list`;
  const announce = !nodes
    ? indexError
      ? INDEX_FAILED
      : LOADING_NOTES
    : noMatch
      ? `No titles or aliases match “${q}”`
      : showRelated
        ? rows.length === 0
          ? NO_RELATED
          : `${relatedLabel}, ${counted(rows.length, ['note', 'notes'])}`
        : label;

  return (
    <div className="flex min-h-0 flex-col gap-2">
      <div className="relative flex shrink-0 items-center">
        <label htmlFor={`${id}-q`} className="sr-only">
          Search titles and aliases
        </label>
        <Icon name="find" size={20} className="pointer-events-none absolute left-3 text-muted" />
        <input
          ref={input}
          id={`${id}-q`}
          type="search"
          role="combobox"
          aria-expanded={rows.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          {...(rows.length > 0 ? { 'aria-activedescendant': optionId(activeIx) } : {})}
          enterKeyHint="go"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          // The sheet gives this field focus on open, not its close button.
          data-autofocus
          value={query}
          placeholder="Search titles and aliases"
          onChange={(e) => {
            setQuery(e.target.value);
            if (create.state === 'message') setCreate({ state: 'idle' });
          }}
          onKeyDown={onKeyDown}
          className="min-h-11 w-full appearance-none rounded-pill border border-solid border-border bg-raised py-3 pr-12 pl-10 type-ui text-ink placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            className="absolute right-0 flex size-11 cursor-pointer items-center justify-center rounded-pill border-0 bg-transparent text-muted"
            onClick={() => {
              setQuery('');
              input.current?.focus();
            }}
          >
            <Icon name="close" size={18} />
          </button>
        )}
      </div>
      <div
        role="group"
        aria-label="Note type"
        className="-mx-1 flex shrink-0 gap-(--space-2) overflow-x-auto *:shrink-0"
        hidden={!chips}
      >
        {SEARCH_FILTERS.map((f) => (
          <Chip
            key={f}
            selected={filter === f}
            onToggle={() => {
              setFilter(f);
              input.current?.focus();
            }}
          >
            {f}
          </Chip>
        ))}
      </div>
      <p role="status" className="sr-only">
        {announce}
      </p>
      {!nodes && indexError ? (
        <EmptyState
          message={INDEX_FAILED}
          detail={INDEX_FAILED_DETAIL}
          {...(onRetryIndex
            ? {
                action: (
                  <Button
                    onClick={() => {
                      onRetryIndex();
                      // The button goes away while the list loads: keep focus in the field.
                      input.current?.focus();
                    }}
                  >
                    Retry
                  </Button>
                ),
              }
            : {})}
        />
      ) : !nodes ? (
        <p className="type-ui m-0 py-2 text-muted">{LOADING_NOTES}</p>
      ) : (
        <section aria-labelledby={`${id}-label`} className="flex min-h-0 flex-col">
          <h3 id={`${id}-label`} className="type-label m-0 mb-1 shrink-0 text-muted uppercase">
            {noMatch ? 'No match' : label}
          </h3>
          <div
            ref={results}
            data-picker-results
            // Shrinks to scroll by itself, but never below 110 px (two rows; past
            // that the content around it scrolls). Shorter results (one row,
            // the no-match block) never shrink: their own height is the minimum.
            className={`overflow-y-auto ${rows.length >= 2 ? 'min-h-[110px]' : 'shrink-0'}`}
          >
            {rows.length > 0 && (
              <ul
                id={listId}
                role="listbox"
                aria-labelledby={`${id}-label`}
                className="m-0 list-none border-0 border-t border-solid border-border p-0"
              >
                {rows.map((row, i) => {
                  const detail = row.alias
                    ? `aka ${row.alias}`
                    : row.node.level > 0
                      ? `in ${fileTitles.get(row.node.file) ?? row.node.file}`
                      : null;
                  return (
                    <li
                      key={row.node.id}
                      id={optionId(i)}
                      role="option"
                      aria-selected={i === activeIx}
                      data-reason={row.reason}
                      onClick={() => pick(row)}
                      className={`flex min-h-14 cursor-pointer items-center gap-3 border-0 border-b border-solid border-border px-2 py-2 hover:bg-sunken ${
                        i === activeIx ? 'bg-sunken' : ''
                      }`}
                    >
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <TypeLabel type={row.node.type} />
                        <span className="truncate font-reading fs-17 leading-snug text-ink">
                          {row.node.title || 'Untitled'}
                        </span>
                        {detail && <span className="truncate type-ui text-muted">{detail}</span>}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            {more && (
              <button
                type="button"
                onClick={() => setShown({ key, n: rows.length + PICKER_PAGE })}
                className="mt-1 flex min-h-11 w-full cursor-pointer items-center justify-center rounded-md border-0 bg-transparent type-ui text-accent hover:bg-sunken"
              >
                Show more
              </button>
            )}
            {showRelated && rows.length === 0 && (
              <p className="type-ui m-0 py-2 text-muted">{NO_RELATED}</p>
            )}
            {!showRelated && q === '' && rows.length === 0 && type && (
              <p className="type-ui m-0 py-2 text-muted">No {NOUNS[type][1]} yet.</p>
            )}
            {noMatch && !allowCreate && (
              <p data-no-match className="type-ui m-0 text-muted">
                No titles or aliases match “{q}”
              </p>
            )}
            {offerCreate && (
              <div className="flex flex-col gap-1 pt-1">
                {noMatch && (
                  <p data-no-match className="type-ui m-0 text-muted">
                    No titles or aliases match “{q}”
                    {filter !== 'All' && result.allCount > 0
                      ? `. Other types have ${counted(result.allCount, ['match', 'matches'])}: choose All.`
                      : ''}
                  </p>
                )}
                <button
                  data-create-note
                  type="button"
                  disabled={!canCreate}
                  aria-describedby={!online ? `${id}-offline` : undefined}
                  onClick={startCreate}
                  className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-2 text-left type-ui text-accent hover:bg-sunken disabled:cursor-not-allowed disabled:text-muted disabled:hover:bg-transparent"
                >
                  <Icon name="new" size={18} />
                  {create.state === 'pending' ? 'Creating…' : `Create note “${q}”`}
                </button>
                {!online && (
                  <p id={`${id}-offline`} className="type-ui m-0 px-2 text-muted">
                    {CREATE_NEEDS_CONNECTION}
                  </p>
                )}
                {online && create.state === 'message' && create.for === q && (
                  <p role="alert" className="type-ui m-0 px-2 text-muted">
                    {create.text}
                  </p>
                )}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
