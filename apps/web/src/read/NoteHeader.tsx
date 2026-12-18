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
}

/**
 * The note header (read-view spec, "Note header"). One row first (C25): below
 * 1024px the quiet "‹ <previous screen>" and the sync status, then the compact
 * Read/Edit toggle (Done beside it in Edit) and the "…" menu; it wraps the
 * controls under Back only when they do not fit. Then the type
 * label and "in <parent>" above the title, and below it "aka <aliases> · created <date> · linked
 * from N" and the file tags as chips. The ID is never shown.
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
}: NoteHeaderProps) {
  const meta: ReactNode[] = [];
  if (aliases.length) meta.push(<span key="aka">aka {aliases.join(', ')}</span>);
  if (created) meta.push(<span key="created">created {formatCreated(created)}</span>);
  if (backlinkCount > 0) meta.push(<span key="links">linked from {backlinkCount}</span>);
  return (
    <header data-note-header className="mb-6">
      {/* The note's header row (C25; the screen's header below 1024px, C01). */}
      <div data-note-row className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1">
        <div className="mr-auto flex min-w-0">
          <ShellBackLink />
        </div>
        <div className="ml-auto flex items-center gap-2">
          <ShellStatus />
          {actions}
          {menu}
        </div>
      </div>
      <p className="m-0 mt-1 flex flex-wrap items-center gap-x-1.5 type-label text-muted uppercase">
        <TypeLabel type={type} />
        {parent && (
          <>
            {' '}
            <span aria-hidden="true">·</span>{' '}
            <span className="tracking-normal normal-case">in</span>{' '}
            {parent.resolved && parent.id ? (
              <a
                href={noteHref(parent.id)}
                data-parent
                className="inline-flex min-h-11 items-center font-reading fs-15 tracking-normal text-org-link normal-case underline decoration-1 underline-offset-2"
              >
                {parent.title}
              </a>
            ) : parent.resolved ? (
              <span
                data-parent="unresolved"
                className="font-reading fs-15 tracking-normal text-org-link normal-case"
              >
                {parent.title}
              </span>
            ) : (
              <span
                data-parent="missing"
                className="font-reading fs-15 tracking-normal normal-case underline decoration-dashed"
              >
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
    </header>
  );
}
