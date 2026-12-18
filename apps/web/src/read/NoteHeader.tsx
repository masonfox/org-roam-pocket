import { formatCreated, inlineText, type Inline, type NoteType } from '@org-roam-pocket/org';
import type { ReactNode } from 'react';
import { TagChip } from '../components/Chip';
import { TypeLabel } from '../components/TypeLabel';
import { ShellBackLink, ShellStatus } from '../shell/chrome';
import { noteHref, type NoteLookup } from './lookup';

export interface ParentInfo {
  /** The parent's ID when the `#+parent` link is an id link. */
  id: string | null;
  title: string;
  /** Whether the parent is in the index, or not yet checked (else shown as missing). */
  resolved: boolean;
}

/** The parent MOC named by `#+parent` (its first link), resolved against the index. */
export function parentOf(parent: Inline[] | null, lookup: NoteLookup): ParentInfo | null {
  if (!parent) return null;
  const link = parent.find((n) => n.t === 'link');
  if (!link || link.t !== 'link') {
    const text = inlineText(parent).trim();
    return text ? { id: null, title: text, resolved: false } : null;
  }
  const node =
    link.linkType === 'id'
      ? lookup.byId(link.target)
      : link.linkType === 'roam'
        ? lookup.byTitle(link.target)
        : undefined;
  const written = link.desc ? inlineText(link.desc) : link.target;
  if (!node && !lookup.available && (link.linkType === 'id' || link.linkType === 'roam')) {
    // Not checked yet: an id parent stays followable, a roam parent is plain text.
    return { id: link.linkType === 'id' ? link.target : null, title: written, resolved: true };
  }
  return node
    ? { id: node.id, title: node.title || written, resolved: true }
    : { id: link.linkType === 'id' ? link.target : null, title: written, resolved: false };
}

interface NoteHeaderProps {
  type: NoteType;
  title: string;
  aliases: readonly string[];
  /** Raw `#+created` value. */
  created: string | null;
  parent: ParentInfo | null;
  backlinkCount: number;
  fileTags: readonly string[];
  /** The header row's controls: the Read/Edit toggle (and Done in Edit). */
  actions?: ReactNode;
  /** The header row's "…" overflow menu (C28), after the toggle. */
  menu?: ReactNode;
  /**
   * Edit (C32): the row stays (Back, status, the Read/Edit toggle and Done);
   * the type label, title, meta line and tag chips give way to the title as a
   * muted sub-header, and the raw `#+filetags:` line in the text names the tags.
   */
  editing?: boolean;
}

/**
 * The note header (read-view spec, "Note header"). One row first (C25): below
 * 1024px the quiet "‹ <previous screen>" and the sync status, then the compact
 * Read/Edit toggle (Done beside it in Edit) and the "…" menu; it wraps the
 * controls under Back only when they do not fit. Then the type
 * label and "in <parent>" above the title, and below it "aka <aliases> · created <date> · linked
 * from N" and the file tags as chips. The ID is never shown. In Edit (C32)
 * only the row stays, with the title under it as a muted sub-header.
 */
export function NoteHeader({
  type,
  title,
  aliases,
  created,
  parent,
  backlinkCount,
  fileTags,
  actions,
  menu,
  editing = false,
}: NoteHeaderProps) {
  const meta: ReactNode[] = [];
  if (aliases.length) meta.push(<span key="aka">aka {aliases.join(', ')}</span>);
  if (created) meta.push(<span key="created">created {formatCreated(created)}</span>);
  if (backlinkCount > 0) meta.push(<span key="links">linked from {backlinkCount}</span>);
  return (
    <header data-note-header className={editing ? 'mb-3' : 'mb-6'}>
      {/* The note's header row (C25; the screen's header below 1024px, C01). */}
      <div data-note-row className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1">
        <div className="mr-auto flex min-w-11 flex-[1_1_0%]">
          <ShellBackLink />
        </div>
        <div
          data-note-controls
          className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-x-2 gap-y-1"
        >
          <ShellStatus />
          {actions}
          {menu}
        </div>
      </div>
      {editing ? (
        <h1
          data-edit-title
          className="m-0 mt-1 font-reading fs-17 font-normal leading-snug text-muted wrap-anywhere"
        >
          {title || 'Untitled'}
        </h1>
      ) : (
        <ReadHeader type={type} title={title} parent={parent} meta={meta} fileTags={fileTags} />
      )}
    </header>
  );
}

/** The read header under the row: type label and parent, title, meta line, tag chips. */
function ReadHeader({
  type,
  title,
  parent,
  meta,
  fileTags,
}: {
  type: NoteType;
  title: string;
  parent: ParentInfo | null;
  meta: ReactNode[];
  fileTags: readonly string[];
}) {
  return (
    <>
      <p className="m-0 mt-1 flex flex-wrap items-center gap-x-1.5 type-label text-muted uppercase">
        <TypeLabel type={type} />
        {parent && (
          <>
            {' '}
            <span aria-hidden="true">·</span> <span>in</span>{' '}
            {parent.resolved && parent.id ? (
              <a
                href={noteHref(parent.id)}
                data-parent
                className="inline-flex min-h-11 min-w-11 items-center text-accent no-underline hover:underline"
              >
                {parent.title}
              </a>
            ) : parent.resolved ? (
              <span data-parent="unresolved" className="text-accent">
                {parent.title}
              </span>
            ) : (
              <span data-parent="missing" className="underline decoration-dashed">
                {parent.title}
              </span>
            )}
          </>
        )}
      </p>
      <h1 className="type-display m-0 mt-1 text-ink">{title || 'Untitled'}</h1>
      {meta.length > 0 && (
        <p data-note-meta className="type-ui m-0 mt-2 text-muted">
          {meta.map((m, i) => (
            <span key={i}>
              {i > 0 && <span aria-hidden="true"> · </span>}
              {m}
            </span>
          ))}
        </p>
      )}
      {fileTags.length > 0 && (
        <ul aria-label="Tags" className="m-0 mt-3 flex list-none flex-wrap gap-1.5 p-0">
          {fileTags.map((t) => (
            <li key={t}>
              <TagChip tag={t} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
