import { headingText } from './OrgView';
import type { Block, MocEntry } from '@org-roam-pocket/org';
import type { ReactNode } from 'react';
import type { BacklinkRowData } from '../api/client';
import { BacklinkRow } from '../components/BacklinkRow';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/icons';
import { ListRow, RowList } from '../components/ListRow';
import { noteHref, type NoteLookup } from './lookup';
import type { ParentInfo } from './NoteHeader';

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

export const MOC_EMPTY = 'This map has no notes yet.';

/**
 * A MOC's `* Notes` entries as a counted list of rows with type labels
 * (read-view spec, "MOC read view") and "Add a note to this map" (batch 12:
 * the link picker, then the two-sided link of moc-linking). A map without
 * entries shows the shared empty state with the same action.
 */
export function MocEntries({
  entries,
  lookup,
  anchor,
  onOpen,
  onAdd = null,
  addWhy = null,
  tools = null,
}: {
  /** The Notes heading's pencil and plus (note view, T2), at the heading's end. */
  tools?: ReactNode;
  /** Opens the picker; null when this note cannot take entries (no `moc` tag, not the root). */
  onAdd?: (() => void) | null;
  /** Why the action is disabled (offline), or null. */
  addWhy?: string | null;
  entries: readonly MocEntry[];
  lookup: NoteLookup;
  /** The Notes heading's anchor (outline target); null when the map has none. */
  anchor: string | null;
  onOpen: (id: string) => void;
}) {
  if (entries.length === 0) {
    return (
      <section data-moc-entries className="mt-6 scroll-mt-20" {...(anchor ? { id: anchor } : {})}>
        {tools && (
          <div className="mb-(--space-2) flex items-baseline justify-between gap-(--space-3)">
            <h2 className="type-title-sm m-0 text-ink">Notes</h2>
            {tools}
          </div>
        )}
        <EmptyState message={MOC_EMPTY} action={<AddToMap onAdd={onAdd} why={addWhy} />} />
      </section>
    );
  }
  return (
    <div data-moc-entries>
      <RowList
        label="Notes"
        heading="title"
        count={entries.length}
        tools={tools}
        {...(anchor ? { id: anchor } : {})}
      >
        {entries.map((e, i) => {
          const node = lookup.byId(e.id);
          // Unchecked (index unavailable) entries stay openable and unlabelled.
          const missing = !node && lookup.available;
          const detail = missing ? `Not found${e.note ? ` · ${e.note}` : ''}` : e.note;
          return (
            <ListRow
              key={`${e.id}-${i}`}
              title={node?.title || e.label}
              // A missing entry keeps the label column empty, in line with its neighbours.
              {...(node ? { type: node.type } : missing ? { type: null } : {})}
              {...(detail ? { detail } : {})}
              onSelect={() => onOpen(e.id)}
              disabled={missing}
            />
          );
        })}
      </RowList>
      <div className="mt-3">
        <AddToMap onAdd={onAdd} why={addWhy} />
      </div>
    </div>
  );
}

/**
 * "Add a note to this map" on its own, for a parent that is no map by type
 * (the configured root note outside `maps/`, without the `moc` tag): shown
 * after the body (round 1, KG).
 */
export function AddToMapAction({ onAdd, why }: { onAdd: () => void; why: string | null }) {
  return (
    <div data-moc-add className="mt-6">
      <AddToMap onAdd={onAdd} why={why} />
    </div>
  );
}

/** A map the app cannot add to: its file has no `moc` tag (only the folder makes it a map). */
export const MOC_ADD_UNTAGGED = 'Only notes tagged moc can list notes.';

/** "Add a note to this map" (batch 12; quiet since C30), disabled with its reason when it cannot be used. */
function AddToMap({ onAdd, why }: { onAdd: (() => void) | null; why: string | null }) {
  const reason = onAdd ? why : MOC_ADD_UNTAGGED;
  return (
    <>
      {/* A quiet accent text action with a plus, not a bordered button (C30). */}
      <Button
        variant="quiet"
        icon={<Icon name="new" size={18} />}
        disabled={reason !== null}
        onClick={onAdd ?? undefined}
        aria-describedby={reason ? 'moc-add-why' : undefined}
      >
        Add a note to this map
      </Button>
      {reason && (
        <p id="moc-add-why" className="type-ui m-0 mt-1.5 text-muted">
          {reason}
        </p>
      )}
    </>
  );
}

/**
 * The side column's first section on a wide screen (C37): "Parent" and the
 * note's parent MOC (`#+parent`), a link when it is in the index, shown as
 * the note header's "in <parent>" shows it otherwise. Nothing when the note
 * has no parent.
 */
export function RailParent({ parent }: { parent: ParentInfo | null }) {
  if (!parent) return null;
  return (
    <div data-rail-parent className="mb-6">
      <h2 className="type-label m-0 mb-1 text-muted uppercase">Parent</h2>
      {parent.resolved && parent.id ? (
        <a
          href={noteHref(parent.id)}
          className="inline-flex min-h-11 items-center type-ui text-accent no-underline hover:underline"
        >
          {parent.title}
        </a>
      ) : (
        <p
          {...(parent.resolved ? {} : { 'data-missing': '' })}
          className={`m-0 flex min-h-11 items-center type-ui ${
            parent.resolved ? 'text-accent' : 'text-ink underline decoration-dashed'
          }`}
        >
          {parent.title}
        </p>
      )}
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
