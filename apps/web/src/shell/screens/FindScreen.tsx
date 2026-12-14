import { useState } from 'react';
import { Chip } from '../../components/Chip';
import { EmptyState } from '../../components/EmptyState';
import { ListRow, RowList } from '../../components/ListRow';
import { SearchField } from '../../components/SearchField';
import type { SampleNote } from '../../sample/sample-notes';

const FILTERS = ['All', 'Notes', 'MOCs', 'People', 'Books', 'Journal'] as const;

/** Find (placeholder until batch 5 builds search): field, type chips, recents. */
export function FindScreen({ recent }: { recent: readonly SampleNote[] }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All');
  const q = query.trim().toLowerCase();
  const matches = q ? recent.filter((n) => n.title.toLowerCase().includes(q)) : recent;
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
            />
          ))}
        </RowList>
      ) : (
        <div className="mt-6">
          <EmptyState message={`No titles match "${query.trim()}".`} detail="Try fewer words." />
        </div>
      )}
    </>
  );
}
