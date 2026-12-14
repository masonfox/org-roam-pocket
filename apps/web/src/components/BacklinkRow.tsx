import type { NoteType } from '@org-roam-pocket/org';
import { RowShell } from './Row';
import { TypeLabel } from './TypeLabel';

interface BacklinkRowProps {
  title: string;
  type: NoteType;
  /** Journal sources carry a one-line snippet around the link. */
  snippet?: string;
  onSelect?: () => void;
  disabled?: boolean;
}

/** A "Linked from" row: source type and title, with the journal snippet when there is one. */
export function BacklinkRow({ title, type, snippet, onSelect, disabled }: BacklinkRowProps) {
  return (
    <RowShell onSelect={onSelect} disabled={disabled}>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
        <TypeLabel type={type} />
        <span className="truncate font-reading text-[16px] text-ink">{title}</span>
        {snippet && (
          <span className="line-clamp-2 font-reading text-[15px] leading-snug text-muted">
            {snippet}
          </span>
        )}
      </span>
    </RowShell>
  );
}
