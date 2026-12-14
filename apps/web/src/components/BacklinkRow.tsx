import type { NoteType } from '@org-roam-pocket/org';
import { Icon } from './icons';
import { TypeLabel } from './TypeLabel';

interface BacklinkRowProps {
  title: string;
  type: NoteType;
  /** Journal sources carry a one-line snippet around the link. */
  snippet?: string;
  onSelect?: () => void;
}

/** A "Linked from" row: source type and title, with the journal snippet when there is one. */
export function BacklinkRow({ title, type, snippet, onSelect }: BacklinkRowProps) {
  const body = (
    <>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
        <TypeLabel type={type} />
        <span className="truncate font-reading text-[16px] text-ink">{title}</span>
        {snippet && (
          <span className="line-clamp-2 font-reading text-[15px] leading-snug text-muted">
            {snippet}
          </span>
        )}
      </span>
      {onSelect && <Icon name="chevron" size={18} className="shrink-0 text-muted" />}
    </>
  );
  const cls =
    'flex min-h-14 w-full items-center gap-3 border-0 border-b border-solid border-border bg-transparent px-1 py-2.5';
  return (
    <li className="list-none">
      {onSelect ? (
        <button
          type="button"
          className={`${cls} cursor-pointer hover:bg-sunken`}
          onClick={onSelect}
        >
          {body}
        </button>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  );
}
