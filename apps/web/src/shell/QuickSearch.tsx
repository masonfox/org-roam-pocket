import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import type { IndexSnapshot } from '../api/client';
import { useOnline } from '../api/useOnline';
import { Icon } from '../components/icons';
import { RowBody } from '../components/Row';
import { SearchField } from '../components/SearchField';
import { useWait } from '../loading/useWait';
import type { NoteSummary } from '../read/lookup';
import { relativeTime } from '../search/relative-time';
import { quickAnnouncement, quickResults, type QuickItem } from './quick-results';
import { shortcutViewport } from './quick-search';

/** The text under a disabled Create row (the same sentence Find shows). */
export const QUICK_CREATE_NEEDS_CONNECTION = 'Creating notes needs a connection.';

/** How long the result count waits after a keystroke before it is spoken. */
const ANNOUNCE_MS = 300;
/** The first line waits a moment after the box opens, so the live region is already registered. */
const FIRST_ANNOUNCE_MS = 150;

export interface QuickSearchProps {
  /** Closes the box. The box returns focus to where it was only on a dismissal (Esc, scrim). */
  onClose: () => void;
  index: IndexSnapshot | null;
  recent: readonly NoteSummary[];
  onOpenNote: (id: string) => void;
  /** Opens Find on Full text with the query. */
  onFullText: (query: string) => void;
  /** Opens New with the query as the title. */
  onCreate: (title: string) => void;
}

function Kbd({ children }: { children: string }) {
  return (
    <kbd className="inline-flex min-w-5 items-center justify-center rounded-sm border border-solid border-border bg-surface px-1.5 font-ui fs-12 leading-[1.35] text-muted">
      {children}
    </kbd>
  );
}

const ROW =
  'flex min-h-14 w-full cursor-pointer items-center gap-3 border-0 border-b border-solid border-border px-4 py-2 text-left';

/**
 * The quick search (search spec, "Quick search"; app-shell spec, "Search
 * shortcut"): a centered box over the page on a native modal `<dialog>`, so the
 * page behind is inert and focus stays inside. A combobox: the field keeps
 * focus and points at the highlighted row with `aria-activedescendant`.
 */
export function QuickSearch({
  onClose,
  index,
  recent,
  onOpenNote,
  onFullText,
  onCreate,
}: QuickSearchProps) {
  // The box is mounted per opening, so it always starts empty at Recent.
  const [query, setQuery] = useState('');
  const [sel, setSel] = useState(0);
  const online = useOnline();
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedScrim = useRef(false);
  const listId = useId();
  const optionId = (key: string) => `${listId}-${key}`;
  // Where focus was when the box opened (read in the render that mounts it).
  const [opener] = useState(() => document.activeElement);

  const q = query.trim();
  const results = useMemo(() => quickResults(query, index, recent), [query, index, recent]);
  const { items, total, noMatch } = results;
  const active = items.length === 0 ? -1 : Math.min(sel, items.length - 1);
  const activeItem = active >= 0 ? items[active] : undefined;

  // A dismissal (Esc, scrim) hands focus back to the opener once the box is gone: while
  // the modal dialog is open the page behind is inert and could not take it.
  const returnFocus = useRef(false);
  const dismiss = () => {
    returnFocus.current = true;
    onClose();
  };
  const dismissRef = useRef(dismiss);
  useEffect(() => {
    dismissRef.current = dismiss;
  });
  useEffect(
    () => () => {
      if (returnFocus.current && opener instanceof HTMLElement && opener.isConnected) {
        opener.focus();
      }
    },
    [opener],
  );

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (!node.open) node.showModal();
    node.querySelector<HTMLInputElement>('input')?.focus();
    // Escape without a key event (Android Back, a screen reader's dismiss).
    const onCancel = (e: Event) => {
      e.preventDefault();
      dismissRef.current();
    };
    // Below 1024px the box has no place (the shortcuts go to Find there).
    const onResize = () => {
      if (shortcutViewport() !== 'wide') dismissRef.current();
    };
    node.addEventListener('cancel', onCancel);
    window.addEventListener('resize', onResize);
    return () => {
      node.removeEventListener('cancel', onCancel);
      window.removeEventListener('resize', onResize);
      // No `close()`: the dialog is removed from the page with the box, which ends
      // its modal state, and `close()` would hand focus back to the opener after a
      // note, Find or New has taken it. A dismissal returns focus itself.
    };
  }, []);

  // The highlighted row stays in view as the arrows move through a long list.
  useEffect(() => {
    if (!activeItem) return;
    document.getElementById(optionId(activeItem.key))?.scrollIntoView?.({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the id is derived from the key
  }, [activeItem?.key]);

  // The result count, spoken a moment after typing stops.
  const announcement = quickAnnouncement(query, results);
  const [spoken, setSpoken] = useState('');
  useEffect(() => {
    const t = setTimeout(
      () => setSpoken(announcement),
      spoken === '' ? FIRST_ANNOUNCE_MS : ANNOUNCE_MS,
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a changed text restarts the wait
  }, [announcement]);

  const run = (item: QuickItem | undefined) => {
    if (!item) return;
    if (item.kind === 'create' && !online) return;
    onClose();
    if (item.kind === 'note') onOpenNote(item.id);
    else if (item.kind === 'text') onFullText(q);
    else onCreate(q);
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    // An input method that is composing owns Escape (it cancels the composition) and Enter.
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      dismiss();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length === 0) return;
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setSel((active + step + items.length) % items.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(activeItem);
    } else if (e.key === 'Tab') {
      // The focus trap: Tab and Shift-Tab cycle through the box's own controls.
      const stops = [
        ...(dialog.current?.querySelectorAll<HTMLElement>('input, button:not([tabindex="-1"])') ??
          []),
      ];
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  const noteCount = items.filter((i) => i.kind === 'note').length;
  const heading =
    q === ''
      ? 'Recent'
      : total !== null && total > 0
        ? total > noteCount
          ? `Top ${noteCount} of ${total}`
          : `${total} ${total === 1 ? 'title' : 'titles'}`
        : null;
  const fromCache =
    !online && index
      ? `From cache · updated ${relativeTime(new Date(index.builtAt), new Date())}`
      : null;
  const createWhy = useId();
  // tasks.md 3.3: this is a small notice line, not a block layout the user
  // is waiting to see, so a timed status (not a placeholder) is enough.
  const indexWait = useWait(q !== '' && index === null, 'quick-search-index');

  const renderItem = (item: QuickItem, i: number) => {
    const selected = i === active;
    const last = i === items.length - 1;
    const tone = selected
      ? 'bg-sunken shadow-[inset_3px_0_0_var(--accent)] forced-colors:outline-2 forced-colors:-outline-offset-2 forced-colors:outline-solid forced-colors:outline-current'
      : 'bg-raised hover:bg-sunken';
    // The last row stays in view whatever the list's length (search spec).
    const pinned = last && item.kind !== 'note' ? 'sticky bottom-0 z-1' : '';
    const hint = selected ? (
      <span aria-hidden="true" className="shrink-0 text-muted">
        ↵
      </span>
    ) : null;
    const common = {
      id: optionId(item.key),
      role: 'option' as const,
      'aria-selected': selected,
      // The box keeps focus in the field: a press must not move it onto the row.
      onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
      onClick: () => run(item),
    };
    if (item.kind === 'note') {
      return (
        <li key={item.key} {...common} className={`${ROW} ${tone}`}>
          <RowBody title={item.title} type={item.type}>
            {item.detail && <span className="truncate type-ui text-muted">{item.detail}</span>}
          </RowBody>
          {hint}
        </li>
      );
    }
    const text = item.kind === 'text';
    const disabled = !text && !online;
    return (
      <li
        key={item.key}
        {...common}
        aria-disabled={disabled ? true : undefined}
        aria-describedby={disabled ? createWhy : undefined}
        className={`${ROW} ${tone} ${pinned} ${disabled ? 'cursor-not-allowed opacity-50 forced-colors:opacity-100' : ''}`}
      >
        <span className="flex min-w-0 flex-1 items-center">
          <span className="flex w-18 shrink-0 items-center text-muted">
            <Icon name={text ? 'find' : 'new'} size={18} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="type-ui fs-17 leading-snug wrap-anywhere text-ink">
              {text ? `Search full text for “${q}”` : `Create note “${q}”`}
            </span>
            {disabled && (
              <span id={createWhy} className="type-ui text-muted">
                {QUICK_CREATE_NEEDS_CONNECTION}
              </span>
            )}
            {text && <span className="type-ui text-muted">Opens Find with Full text selected</span>}
          </span>
        </span>
        {hint ?? (text ? <Icon name="chevron" size={18} className="shrink-0 text-muted" /> : null)}
      </li>
    );
  };

  return createPortal(
    <dialog
      ref={dialog}
      aria-label="Quick search"
      data-quick-search
      onMouseDown={(e) => {
        pressedScrim.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        const onScrim = pressedScrim.current && e.target === e.currentTarget;
        pressedScrim.current = false;
        if (onScrim) dismiss();
      }}
      onKeyDown={onKeyDown}
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none border-0 bg-ink/40 p-0 text-ink backdrop:bg-transparent motion-safe:animate-[fade-in_120ms_ease-out] forced-colors:bg-transparent"
    >
      <div
        style={{ boxShadow: '0 16px 48px color-mix(in srgb, var(--ink) 28%, transparent)' }}
        className="absolute top-[6vh] left-1/2 flex max-h-[min(42rem,calc(100dvh-12vh-24px))] w-160 max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col overflow-hidden rounded-lg border border-solid border-border bg-raised"
      >
        <div className="p-3">
          <SearchField
            value={query}
            onChange={(v) => {
              setQuery(v);
              setSel(0);
            }}
            label="Search titles and aliases"
            inputProps={{
              role: 'combobox',
              'aria-expanded': true,
              'aria-haspopup': 'listbox',
              'aria-controls': listId,
              'aria-autocomplete': 'list',
              'aria-activedescendant': activeItem ? optionId(activeItem.key) : undefined,
            }}
          />
          {fromCache && (
            <p data-from-cache className="type-ui m-0 mt-2 px-1 text-muted">
              {fromCache}
            </p>
          )}
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          {q !== '' && index === null && indexWait !== 'quiet' && (
            <p role="status" className="type-ui m-0 px-4 pt-2 pb-3 text-muted">
              Notes are still loading.
            </p>
          )}
          {noMatch && (
            <p className="type-ui m-0 px-4 pt-2 pb-3 text-muted">
              No titles or aliases match “{q}”
            </p>
          )}
          {heading && (
            <h2 className="type-label m-0 border-0 border-b border-solid border-border px-4 pb-1 text-muted uppercase">
              {heading}
            </h2>
          )}
          <ul
            id={listId}
            role="listbox"
            aria-label={q === '' ? 'Recent notes' : 'Results'}
            // `scroll-pb-14`: the pinned last row (56px) covers the list's bottom edge, so a
            // row scrolled into view stops above it (WCAG 2.4.11, focus not obscured).
            className="m-0 min-h-0 flex-1 scroll-pb-14 list-none overflow-y-auto p-0"
          >
            {items.map(renderItem)}
          </ul>
        </div>
        <div
          data-quick-footer
          className="flex items-center gap-4 border-0 border-t border-solid border-border bg-surface px-4 py-2 type-label text-muted"
        >
          <span className="flex items-center gap-1.5">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> Navigate
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>↵</Kbd> Open
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>Esc</Kbd> Close
          </span>
        </div>
        <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {spoken}
        </p>
      </div>
    </dialog>,
    document.body,
  );
}
