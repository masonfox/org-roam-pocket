import type { ReactNode } from 'react';
import { Button } from '../../components/Button';
import { StatusIndicator } from '../../sync/StatusIndicator';
import { statusLabel, type SyncStatus } from '../../sync/status';
import { ThemeSwitcher } from '../../theme/ThemeSwitcher';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8 first:mt-0">
      <h2 className="type-label m-0 mb-2 text-muted uppercase">{title}</h2>
      {children}
    </section>
  );
}

function Detail({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-4 border-0 border-b border-solid border-border">
      <dt className="type-ui text-muted">{term}</dt>
      <dd className="m-0 type-ui text-ink">{children}</dd>
    </div>
  );
}

/**
 * More: theme setting, sync status and details, app information (app-shell
 * spec, "More tab"). Sync details show placeholders until batch 10 wires them.
 */
export function MoreScreen({ status }: { status: SyncStatus }) {
  return (
    <>
      <Section title="Appearance">
        <ThemeSwitcher showLabel={false} />
        <p className="type-ui mt-2 mb-0 text-muted">System follows your device: Light or Dark.</p>
      </Section>
      <Section title="Sync">
        <dl className="m-0 border-0 border-t border-solid border-border">
          <Detail term="Status">
            <span className="inline-flex items-center gap-1">
              <StatusIndicator status={status} className="-my-2 px-0" />
              {status.kind === 'saved' && <span aria-hidden="true">{statusLabel(status)}</span>}
            </span>
          </Detail>
          <Detail term="Last sync">—</Detail>
          <Detail term="Local head">—</Detail>
          <Detail term="Remote head">—</Detail>
          <Detail term="Queued">0</Detail>
        </dl>
        <Button variant="secondary" className="mt-4" disabled>
          Sync now
        </Button>
      </Section>
      <Section title="About">
        <dl className="m-0 border-0 border-t border-solid border-border">
          <Detail term="App">org-roam-pocket</Detail>
          <Detail term="Version">0.0.0</Detail>
        </dl>
      </Section>
    </>
  );
}
