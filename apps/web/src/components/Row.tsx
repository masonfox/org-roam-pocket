import type { NoteType } from '@org-roam-pocket/org';
import type { ReactNode } from 'react';
import { TypeLabel } from './TypeLabel';

interface RowShellProps {
  /** The row's own content (labels, title, detail, trailing text). */
  children: ReactNode;
  onSelect?: (() => void) | undefined;
  disabled?: boolean | undefined;
  /** Identifies the row's button for a caller that needs to find and focus it again (Find restore, task 8.3). */
  resultId?: string | undefined;
}

const ROW =
  'flex min-h-14 w-full items-center gap-3 border-0 border-b border-solid border-border bg-transparent px-1 py-3';

/**
 * The shared list-row frame for ListRow and BacklinkRow: the list item, the
 * row sizing and divider, and, when `onSelect` is set, a full-width button
 * (which can be disabled). No trailing chevron (conformance C22).
 */
export function RowShell({ children, onSelect, disabled, resultId }: RowShellProps) {
  return (
    <li className="list-none">
      {onSelect ? (
        <button
          type="button"
          className={`${ROW} cursor-pointer hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-50`}
          onClick={onSelect}
          disabled={disabled}
          {...(resultId ? { 'data-result-id': resultId } : {})}
        >
          {children}
        </button>
      ) : (
        <div className={ROW}>{children}</div>
      )}
    </li>
  );
}

interface RowBodyProps {
  title: string;
  /**
   * The type label in the left column. `null` keeps the column empty, so a row
   * whose type is unknown still lines up with its labelled neighbours.
   */
  type?: NoteType | null | undefined;
  /** Lines under the title (meta, a snippet), in the title's column. */
  children?: ReactNode;
}

/**
 * A row's two columns (conformance C22): the type label in a 72px column
 * (wider only when large text needs it) on the title's baseline, then the title
 * in the UI face at 17px and its meta below. Shared by list, backlink and
 * link-picker rows.
 */
export function RowBody({ title, type, children }: RowBodyProps) {
  return (
    <span data-row-body className="flex min-w-0 flex-1 flex-wrap items-baseline text-left">
      {type !== undefined && (
        <span data-row-label className="w-18 min-w-fit shrink-0 pr-(--space-2)">
          {type && <TypeLabel type={type} />}
        </span>
      )}
      {/* Below this width (it grows with dynamic type) the title drops under
          the label, as the pre-B2 stacked row did, instead of truncating. */}
      <span className="flex min-w-0 flex-1 basis-[calc(160*var(--type-unit))] flex-col">
        <span data-row-title className="truncate type-ui fs-17 leading-snug text-ink">
          {title}
        </span>
        {children}
      </span>
    </span>
  );
}
