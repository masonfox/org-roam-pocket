import type { ReactNode } from 'react';
import { Icon } from './icons';

interface RowShellProps {
  /** The row's own content (labels, title, detail, trailing text). */
  children: ReactNode;
  onSelect?: (() => void) | undefined;
  disabled?: boolean | undefined;
}

const ROW =
  'flex min-h-14 w-full items-center gap-3 border-0 border-b border-solid border-border bg-transparent px-1 py-2.5';

/**
 * The shared list-row frame for ListRow and BacklinkRow: the list item, the
 * row sizing and divider, and, when `onSelect` is set, a full-width button
 * (which can be disabled) with a trailing chevron.
 */
export function RowShell({ children, onSelect, disabled }: RowShellProps) {
  return (
    <li className="list-none">
      {onSelect ? (
        <button
          type="button"
          className={`${ROW} cursor-pointer hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-50`}
          onClick={onSelect}
          disabled={disabled}
        >
          {children}
          <Icon name="chevron" size={18} className="shrink-0 text-muted" />
        </button>
      ) : (
        <div className={ROW}>{children}</div>
      )}
    </li>
  );
}
