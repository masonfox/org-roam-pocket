import type { NoteType } from '@org-roam-pocket/org';
import type { ReactNode } from 'react';
import { RowShell } from './Row';
import { TypeLabel } from './TypeLabel';

interface ListRowProps {
  title: string;
  type?: NoteType;
  /** One line under the title (path, alias hint, date). */
  detail?: ReactNode;
  /** Trailing content such as a count; a chevron is shown when `onSelect` is set. */
  trailing?: ReactNode;
  onSelect?: () => void;
  disabled?: boolean;
}

/** The note list row: title in the reading face, type label, optional detail. */
export function ListRow({ title, type, detail, trailing, onSelect, disabled }: ListRowProps) {
  return (
    <RowShell onSelect={onSelect} disabled={disabled}>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
        {type && <TypeLabel type={type} />}
        <span className="truncate font-reading text-[17px] leading-snug text-ink">{title}</span>
        {detail && <span className="truncate type-ui text-muted">{detail}</span>}
      </span>
      {trailing && <span className="shrink-0 type-ui text-muted">{trailing}</span>}
    </RowShell>
  );
}

interface RowListProps {
  label?: string;
  /** Shown after the label as `Label · N` (Linked from, a MOC's Notes). */
  count?: number;
  /** Anchor id for the section heading (outline targets). */
  id?: string;
  children: ReactNode;
}

/** A list of rows with an optional section label and count. */
export function RowList({ label, count, id, children }: RowListProps) {
  return (
    <section className="mt-6">
      {label && (
        <h2 id={id} className="type-label m-0 mb-1 scroll-mt-20 text-muted uppercase">
          {label}
          {count !== undefined && (
            <>
              <span aria-hidden="true"> · </span>
              <span className="sr-only">, </span>
              <span data-count>{count}</span>
            </>
          )}
        </h2>
      )}
      <ul className="m-0 list-none border-0 border-t border-solid border-border p-0">{children}</ul>
    </section>
  );
}
