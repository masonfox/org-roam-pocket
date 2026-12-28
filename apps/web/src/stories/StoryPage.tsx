import { useState, type ReactNode } from 'react';
import { BacklinkRow } from '../components/BacklinkRow';
import { Button } from '../components/Button';
import { Chip, TagChip } from '../components/Chip';
import { EmptyState } from '../components/EmptyState';
import { ListRow, RowList } from '../components/ListRow';
import { ReadEditToggle, type NoteMode } from '../components/ReadEditToggle';
import { SearchField } from '../components/SearchField';
import { Sheet, SheetPanel } from '../components/Sheet';
import { Toast, ToastView } from '../components/Toast';
import { Placeholder, type PlaceholderVariant } from '../loading/Placeholder';
import { SAMPLE_BACKLINKS, SAMPLE_RECENT } from '../sample/sample-notes';
import { StatusIndicator } from '../sync/StatusIndicator';
import { statusLabel, type SyncStatus } from '../sync/status';
import { ThemeSwitcher } from '../theme/ThemeSwitcher';

/**
 * Component story page (`/stories.html`): every core component in its states,
 * plus the proposed status and org syntax colors on each background for the
 * device review in task 3.5. All content is invented sample text.
 */

const STATUSES: SyncStatus[] = [
  { kind: 'saved' },
  { kind: 'saving' },
  { kind: 'queued', count: 2 },
  { kind: 'conflict' },
  { kind: 'not-synced' },
];

const BACKGROUNDS = [
  { name: 'surface', cls: 'bg-surface' },
  { name: 'raised', cls: 'bg-raised' },
  { name: 'sunken', cls: 'bg-sunken' },
] as const;

const COLOR_SAMPLES = [
  { token: '--status-saved', cls: 'text-status-saved', text: 'Saved' },
  { token: '--status-saving', cls: 'text-status-saving', text: 'Saving' },
  { token: '--status-queued', cls: 'text-status-queued', text: '2 queued' },
  { token: '--status-conflict', cls: 'text-status-conflict', text: 'Conflict' },
  { token: '--status-error', cls: 'text-status-error', text: 'Not synced' },
  { token: '--org-todo', cls: 'text-org-todo font-code', text: 'TODO' },
  { token: '--org-done', cls: 'text-org-done font-code', text: 'DONE' },
  { token: '--org-tag', cls: 'text-org-tag font-code', text: ':garden:' },
  { token: '--org-link', cls: 'text-org-link font-code underline', text: 'Sample link' },
  { token: '--org-date', cls: 'text-org-date font-code', text: '[2026-12-14]' },
  { token: '--org-meta', cls: 'text-org-meta font-code', text: '#+filetags:' },
] as const;

const FILTER_COUNTS = [
  ['All', 24],
  ['Notes', 15],
  ['MOCs', 4],
  ['People', 5],
] as const;

const PLACEHOLDER_VARIANTS: PlaceholderVariant[] = ['note', 'day', 'tasks', 'results', 'rows'];

function Story({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="type-label m-0 text-muted uppercase">{title}</h2>
      {note && <p className="type-ui mt-1 mb-0 text-muted">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function OrgSample() {
  return (
    <pre className="m-0 overflow-x-auto rounded-md bg-raised p-4 type-code text-ink">
      <span className="text-org-meta">#+title:</span> Garden planning{'\n'}
      <span className="text-org-meta">#+filetags:</span>{' '}
      <span className="text-org-tag">:garden:moc:</span>
      {'\n\n'}
      <span className="font-semibold">* </span>
      <span className="text-org-todo font-semibold">TODO</span>{' '}
      <span className="font-semibold">Order the seed catalogue</span>{' '}
      <span className="text-org-tag">:spring:</span>
      {'\n'}
      {'  '}
      <span className="text-org-meta">SCHEDULED:</span>{' '}
      <span className="text-org-date">{'<2026-12-20 Sun>'}</span>
      {'\n'}
      <span className="font-semibold">* </span>
      <span className="text-org-done">DONE</span>{' '}
      <span className="text-org-done">Sketch the bed layout</span>
      {'\n'}
      {'  '}See <span className="text-org-link underline">Bread baking basics</span> for the timing.
      {'\n'}
      {'  '}
      <span className="text-org-meta">:PROPERTIES:</span>
      {'\n'}
      {'  '}
      <span className="text-org-meta">:CREATED:</span>{' '}
      <span className="text-org-date">[2026-12-14 Mon]</span>
      {'\n'}
      {'  '}
      <span className="text-org-meta">:END:</span>
    </pre>
  );
}

export function StoryPage() {
  const [query, setQuery] = useState('garden');
  const [filter, setFilter] = useState('All');
  const [mode, setMode] = useState<NoteMode>('read');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  return (
    <div data-ready className="min-h-dvh bg-surface text-ink">
      <main className="mx-auto max-w-2xl px-4 pt-[max(24px,env(safe-area-inset-top))] pb-16">
        <h1 className="type-display m-0">Components</h1>
        <p className="type-ui mt-2 mb-0 text-muted">
          Core components in the Margin tokens. Sample content is invented.
        </p>

        <Story title="Theme">
          <ThemeSwitcher showLabel={false} />
        </Story>

        <Story
          title="Status and org syntax colors (proposed, for device review)"
          note="Each token as text on the three backgrounds."
        >
          <div className="overflow-hidden rounded-md border border-solid border-border">
            <div className="grid grid-cols-[minmax(0,1.1fr)_repeat(3,minmax(0,1fr))]">
              <span className="type-label bg-sunken px-2 py-2 text-muted uppercase">Token</span>
              {BACKGROUNDS.map((b) => (
                <span key={b.name} className="type-label bg-sunken px-2 py-2 text-muted uppercase">
                  {b.name}
                </span>
              ))}
              {COLOR_SAMPLES.map((c) => (
                <div key={c.token} className="contents">
                  <span className="border-0 border-t border-solid border-border bg-raised px-2 py-2 font-code text-[12px] text-muted">
                    {c.token}
                  </span>
                  {BACKGROUNDS.map((b) => (
                    <span
                      key={b.name}
                      className={`truncate border-0 border-t border-solid border-border px-2 py-2 text-[14px] ${b.cls} ${c.cls}`}
                    >
                      {c.text}
                    </span>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </Story>

        <Story
          title="Status indicator"
          note="Saved is a 6px dot only. Conflict and Not synced are buttons."
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {STATUSES.map((s) => (
              <span key={s.kind} className="inline-flex items-center gap-1">
                <StatusIndicator status={s} onOpen={() => setToast(`${statusLabel(s)} details`)} />
                {s.kind === 'saved' && <span className="type-ui text-muted">(Saved)</span>}
              </span>
            ))}
          </div>
        </Story>

        <Story title="Org syntax sample">
          <OrgSample />
        </Story>

        <Story title="Buttons">
          <div className="flex flex-wrap gap-3">
            <Button variant="primary">Save</Button>
            <Button variant="secondary">Cancel</Button>
            <Button variant="quiet">Show more</Button>
            <Button variant="danger">Keep mine</Button>
            <Button variant="primary" disabled>
              Done
            </Button>
          </div>
        </Story>

        <Story title="Read / Edit toggle">
          <ReadEditToggle mode={mode} onChange={setMode} />
        </Story>

        <Story title="Search field">
          <SearchField value={query} onChange={setQuery} />
        </Story>

        <Story title="Chips" note="Filter chips with counts, and tag chips.">
          <div className="flex flex-wrap items-center gap-x-2">
            {FILTER_COUNTS.map(([f, count]) => (
              <Chip key={f} selected={filter === f} onToggle={() => setFilter(f)} count={count}>
                {f}
              </Chip>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <TagChip tag="garden" />
            <TagChip tag="spring" />
            <TagChip tag="moc" />
          </div>
        </Story>

        <Story title="List rows">
          <RowList>
            {SAMPLE_RECENT.slice(0, 3).map((n) => (
              <ListRow
                key={n.key}
                title={n.title}
                type={n.type}
                {...(n.detail ? { detail: n.detail } : {})}
                onSelect={() => undefined}
              />
            ))}
          </RowList>
        </Story>

        <Story title="Backlink rows (Linked from)">
          <RowList>
            {SAMPLE_BACKLINKS.map((b) => (
              <BacklinkRow
                key={b.key}
                title={b.title}
                type={b.type}
                {...('snippet' in b ? { snippet: b.snippet } : {})}
                onSelect={() => undefined}
              />
            ))}
          </RowList>
        </Story>

        <Story title="Empty state">
          <EmptyState
            message="This map has no notes yet."
            action={<Button variant="primary">Add a note to this map</Button>}
          />
        </Story>

        <Story
          title="Loading placeholders"
          note="Static, themed shapes (design D9); no animation, in every theme and in forced colors."
        >
          <div className="flex flex-col gap-6" data-placeholder-gallery>
            {PLACEHOLDER_VARIANTS.map((variant) => (
              <div key={variant}>
                <p className="type-ui mb-1 text-muted">{variant}</p>
                <Placeholder variant={variant} />
              </div>
            ))}
          </div>
        </Story>

        <Story title="Toast" note="Dark in every theme, 4 seconds, never for plain saves.">
          <ToastView
            message="Linked to Garden planning"
            action={{ label: 'Undo', onAction: () => undefined }}
          />
          <div className="mt-3">
            <Button onClick={() => setToast('Linked to Garden planning')}>Show a toast</Button>
          </div>
        </Story>

        <Story title="Sheet" note="Bottom sheet; slides up unless reduced motion is on.">
          <div className="rounded-lg bg-sunken px-3 pt-6">
            <SheetPanel title="Link to MOC" onClose={() => undefined}>
              <RowList>
                <ListRow title="Garden planning (MOC)" type="moc" onSelect={() => undefined} />
                <ListRow title="Kitchen experiments (MOC)" type="moc" onSelect={() => undefined} />
              </RowList>
            </SheetPanel>
          </div>
          <div className="mt-3">
            <Button onClick={() => setSheetOpen(true)}>Open the sheet</Button>
          </div>
        </Story>
      </main>

      <Sheet open={sheetOpen} onClose={() => setSheetOpen(false)} title="Link to MOC">
        <RowList>
          <ListRow title="Garden planning (MOC)" type="moc" onSelect={() => setSheetOpen(false)} />
        </RowList>
      </Sheet>
      {toast && (
        <Toast
          message={toast}
          action={{ label: 'Undo', onAction: () => setToast(null) }}
          onDismiss={() => setToast(null)}
        />
      )}
    </div>
  );
}
