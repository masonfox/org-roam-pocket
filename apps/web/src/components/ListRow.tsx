import type { NoteType } from '@org-roam-pocket/org';
import type { ReactNode } from 'react';
import { RowBody, RowShell } from './Row';

interface ListRowProps {
  title: string;
  /** The type label; `null` keeps its column empty (a type the index cannot say). */
  type?: NoteType | null;
  /** One line under the title (path, alias hint, date). */
  detail?: ReactNode;
  /** Trailing content such as a count. */
  trailing?: ReactNode;
  onSelect?: () => void;
  disabled?: boolean;
  /** Identifies the row's button for a caller that needs to find and focus it again (Find restore, task 8.3). */
  resultId?: string;
}

/** The note list row (conformance C22): type label column, title in the UI face, optional meta. */
export function ListRow({
  title,
  type,
  detail,
  trailing,
  onSelect,
  disabled,
  resultId,
}: ListRowProps) {
  return (
    <RowShell onSelect={onSelect} disabled={disabled} resultId={resultId}>
      <RowBody title={title} type={type}>
        {detail && <span className="truncate type-ui text-muted">{detail}</span>}
      </RowBody>
      {trailing && <span className="shrink-0 type-ui text-muted">{trailing}</span>}
    </RowShell>
  );
}

interface RowListProps {
  label?: string;
  /** Shown after the label as `Label · N` (Linked from), or right-aligned on a title heading. */
  count?: number;
  /**
   * `label`: the small caps section label (default). `title`: a section title
   * in the reading face with the count right-aligned (a MOC's Notes, C30).
   */
  heading?: 'label' | 'title';
  /** Anchor id for the section heading (outline targets). */
  id?: string;
  /** Controls at the end of a `title` heading, outside it (a MOC Notes heading's pencil and plus). */
  tools?: ReactNode;
  children: ReactNode;
}

/** A list of rows with an optional section label (or title) and count. */
export function RowList({ label, count, heading = 'label', id, tools, children }: RowListProps) {
  return (
    <section className="mt-6">
      {label && heading === 'title' && tools && (
        <div className="mb-(--space-2) flex items-baseline gap-(--space-3)">
          <h2
            id={id}
            className="type-title-sm m-0 flex min-w-0 flex-1 scroll-mt-20 items-baseline justify-between gap-(--space-3) text-ink"
          >
            <span>{label}</span>
            {count !== undefined && (
              <span className="type-ui text-muted">
                <span className="sr-only">, </span>
                <span data-count>{count}</span>
              </span>
            )}
          </h2>
          {tools}
        </div>
      )}
      {label && heading === 'title' && !tools && (
        <h2
          id={id}
          className="type-title-sm m-0 mb-(--space-2) flex scroll-mt-20 items-baseline justify-between gap-(--space-3) text-ink"
        >
          <span>{label}</span>
          {count !== undefined && (
            <span className="type-ui text-muted">
              <span className="sr-only">, </span>
              <span data-count>{count}</span>
            </span>
          )}
        </h2>
      )}
      {label && heading === 'label' && (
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
