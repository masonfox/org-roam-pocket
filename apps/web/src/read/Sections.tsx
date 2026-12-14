import { headingText } from './OrgView';
import type { Block, MocEntry } from '@org-roam-pocket/org';
import type { BacklinkRowData } from '../api/client';
import { BacklinkRow } from '../components/BacklinkRow';
import { Button } from '../components/Button';
import { ListRow, RowList } from '../components/ListRow';
import type { NoteLookup } from './lookup';

/**
 * "Linked from · N" (read-view spec, "Backlinks section"): one row per source
 * note with its type label and title, plus a snippet for journal sources.
 * Hidden when there are none.
 */
export function Backlinks({
  rows,
  onOpen,
}: {
  rows: readonly BacklinkRowData[];
  onOpen: (id: string) => void;
}) {
  if (rows.length === 0) return null;
  return (
    <div data-backlinks>
      <RowList label="Linked from" count={rows.length}>
        {rows.map((b) => (
          <BacklinkRow
            key={b.sourceId}
            title={b.sourceTitle || 'Untitled'}
            type={b.sourceType}
            {...(b.snippet ? { snippet: b.snippet } : {})}
            onSelect={() => onOpen(b.sourceId)}
          />
        ))}
      </RowList>
    </div>
  );
}

/**
 * A MOC's `* Notes` entries as a counted list of rows with type labels
 * (read-view spec, "MOC read view"). "Add a note to this map" needs the link
 * picker (batch 7) and two-sided MOC linking (batch 12): disabled until then.
 */
export function MocEntries({
  entries,
  lookup,
  anchor,
  onOpen,
}: {
  entries: readonly MocEntry[];
  lookup: NoteLookup;
  anchor: string;
  onOpen: (id: string) => void;
}) {
  return (
    <div data-moc-entries>
      <RowList label="Notes" count={entries.length} id={anchor}>
        {entries.map((e, i) => {
          const node = lookup.byId(e.id);
          const detail = node ? e.note : `Not found${e.note ? ` · ${e.note}` : ''}`;
          return (
            <ListRow
              key={`${e.id}-${i}`}
              title={node?.title || e.label}
              {...(node ? { type: node.type } : {})}
              {...(detail ? { detail } : {})}
              onSelect={() => onOpen(e.id)}
              disabled={!node}
            />
          );
        })}
      </RowList>
      <div className="mt-3">
        <Button
          variant="secondary"
          disabled
          aria-describedby="moc-add-later"
          className="w-full sm:w-auto"
        >
          Add a note to this map
        </Button>
        <p id="moc-add-later" className="type-ui m-0 mt-1.5 text-muted">
          Linking notes to a map arrives in a later build.
        </p>
      </div>
    </div>
  );
}

/** The outline: the note's headings, indented by level, as buttons that scroll to them. */
export function Outline({
  headings,
  onJump,
}: {
  headings: readonly Extract<Block, { t: 'heading' }>[];
  onJump: (anchor: string) => void;
}) {
  if (headings.length === 0) return null;
  const top = Math.min(...headings.map((h) => h.level));
  return (
    <nav aria-label="Outline" data-outline>
      <h2 className="type-label m-0 mb-1 text-muted uppercase">Outline</h2>
      <ul className="m-0 list-none p-0">
        {headings.map((h) => (
          <li key={h.anchor}>
            <button
              type="button"
              onClick={() => onJump(h.anchor)}
              style={{ paddingLeft: `${(h.level - top) * 14 + 8}px` }}
              className="flex min-h-11 w-full cursor-pointer items-center rounded-md border-0 bg-transparent pr-2 text-left type-ui text-ink hover:bg-sunken"
            >
              <span className="line-clamp-2">{headingText(h)}</span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
