import type { NoteType } from '@org-roam-pocket/org';
import { useState } from 'react';
import { Chip } from '../../components/Chip';
import { EmptyState } from '../../components/EmptyState';
import { ListRow, RowList } from '../../components/ListRow';
import { SearchField } from '../../components/SearchField';
import type { NoteSummary } from '../../read/lookup';

const FILTERS = ['All', 'Notes', 'MOCs', 'People', 'Books', 'Journal'] as const;
type Filter = (typeof FILTERS)[number];

/** The note type each chip keeps; All keeps everything. */
const FILTER_TYPES: Record<Exclude<Filter, 'All'>, NoteType> = {
  Notes: 'note',
  MOCs: 'moc',
  People: 'person',
  Books: 'literature',
  Journal: 'journal',
};

/** Find (placeholder until batch 5 builds search): field, type chips, recents. */
export function FindScreen({
  recent,
  onOpen,
}: {
  recent: readonly NoteSummary[];
  /** Opens a note (rows with an `href`). */
  onOpen?: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('All');
  const q = query.trim().toLowerCase();
  const type = filter === 'All' ? null : FILTER_TYPES[filter];
  const matches = recent.filter(
    (n) => (type === null || n.type === type) && (!q || n.title.toLowerCase().includes(q)),
  );
  return (
    <>
      <SearchField value={query} onChange={setQuery} label="Search titles and aliases" />
      <div className="-mx-1 mt-2 flex flex-wrap gap-x-2">
        {FILTERS.map((f) => (
          <Chip key={f} selected={filter === f} onToggle={() => setFilter(f)}>
            {f}
          </Chip>
        ))}
      </div>
      {matches.length ? (
        <RowList label={q ? 'Titles' : 'Recent'}>
          {matches.map((n) => (
            <ListRow
              key={n.key}
              title={n.title}
              type={n.type}
              {...(n.detail ? { detail: n.detail } : {})}
              {...(n.href && onOpen ? { onSelect: () => onOpen(n.key) } : {})}
            />
          ))}
        </RowList>
      ) : (
        <div className="mt-6">
          {q ? (
            <EmptyState
              message={`No ${type ? `${filter} ` : ''}titles match "${query.trim()}".`}
              detail="Try fewer words."
            />
          ) : (
            <EmptyState
              message={`No ${filter} in recent notes.`}
              detail="Choose All to see every note."
            />
          )}
        </div>
      )}
    </>
  );
}
