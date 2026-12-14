import type { NoteType } from '@org-roam-pocket/org';
import type { ReactNode } from 'react';
import { Icon } from './icons';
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
  const body = (
    <>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
        {type && <TypeLabel type={type} />}
        <span className="truncate font-reading text-[17px] leading-snug text-ink">{title}</span>
        {detail && <span className="truncate type-ui text-muted">{detail}</span>}
      </span>
      {trailing && <span className="shrink-0 type-ui text-muted">{trailing}</span>}
      {onSelect && <Icon name="chevron" size={18} className="shrink-0 text-muted" />}
    </>
  );
  const cls =
    'flex min-h-14 w-full items-center gap-3 border-0 border-b border-solid border-border bg-transparent px-1 py-2.5';
  if (!onSelect) return <li className={cls}>{body}</li>;
  return (
    <li className="list-none">
      <button
        type="button"
        className={`${cls} cursor-pointer hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-50`}
        onClick={onSelect}
        disabled={disabled}
      >
        {body}
      </button>
    </li>
  );
}

/** A list of rows with an optional section label. */
export function RowList({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      {label && <h2 className="type-label m-0 mb-1 text-muted uppercase">{label}</h2>}
      <ul className="m-0 list-none border-0 border-t border-solid border-border p-0">{children}</ul>
    </section>
  );
}
