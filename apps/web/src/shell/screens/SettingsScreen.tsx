import { useEffect, useId, useState, type ReactNode } from 'react';
import type { CopyMeta, OfflineCache } from '../../offline/cache';
import type { JournalQueue, Persistence, QueueState } from '../../offline/queue';
import type { SyncDetails, SyncOutcome } from '../../api/client';
import { Button } from '../../components/Button';
import { StatusIndicator } from '../../sync/StatusIndicator';
import type { SyncStatus } from '../../sync/status';
import { ThemeSwitcher } from '../../theme/ThemeSwitcher';
import {
  DEFAULT_SIDEBAR_TITLE,
  SIDEBAR_TITLE_MAX,
  useSidebarTitle,
  saveSidebarTitle,
  type SaveTitleResult,
} from '../sidebar-title';
import { BUILD_VERSION } from '../version';

/** A time as the Settings tab shows it (device locale), or a dash. */
function when(iso: string | null | undefined): string {
  if (!iso) return '—';
  const t = new Date(iso);
  return Number.isNaN(t.getTime())
    ? '—'
    : t.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** A commit id as a short hash, or a dash. */
const short = (rev: string | null | undefined) => (rev ? rev.slice(0, 7) : '—');

/** The writes-disabled line (batch 8 follow-up): the server's reason, never the key. */
export function writesLine(details: SyncDetails | null): string | null {
  if (!details || details.writes.enabled) return null;
  return details.writes.message;
}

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

/** A Version label with its commit part in the code face, like Branch head. */
function VersionText({ label }: { label: string }) {
  const m = /^(.*) \((.+)\)$/.exec(label);
  if (!m) return <>{label}</>;
  return (
    <>
      {m[1]} (<span className="font-code">{m[2]}</span>)
    </>
  );
}

/**
 * The "Sidebar title" field: saved on blur or Enter (blank, or only spaces,
 * puts the default back), Reset restores "Notes". Like the theme it applies
 * at once; unlike it, the server keeps it. The field shows what is saved, so a trimmed or cut
 * title reads as it will appear. Offline the field is locked (the title is the
 * server's, shared by every device; nothing is queued).
 */
function SidebarTitleField({
  online,
  save,
}: {
  online: boolean;
  save: (raw: string) => Promise<SaveTitleResult>;
}) {
  const saved = useSidebarTitle();
  const [draft, setDraft] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  const hintId = `${id}-hint`;
  const shown = draft ?? (saved === DEFAULT_SIDEBAR_TITLE ? '' : saved);
  // The title is the server's, so it cannot change offline and nothing is queued for later.
  const locked = !online;
  const send = (raw: string) => {
    setDraft(null);
    setProblem(null);
    void save(raw).then((res) => setProblem(res.ok ? null : res.message));
  };
  const commit = () => {
    if (draft === null) return;
    send(draft);
  };
  return (
    <>
      <label htmlFor={id} className="type-ui mb-1.5 block text-muted">
        Sidebar title
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <input
          id={id}
          type="text"
          autoComplete="off"
          autoCapitalize="sentences"
          spellCheck={false}
          enterKeyHint="done"
          maxLength={SIDEBAR_TITLE_MAX}
          placeholder={DEFAULT_SIDEBAR_TITLE}
          aria-describedby={hintId}
          disabled={locked}
          value={shown}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            }
          }}
          className="min-h-11 min-w-0 flex-1 rounded-md border border-solid border-border bg-sunken px-3 py-2.5 font-reading fs-17 text-ink placeholder:text-muted"
        />
        <Button
          variant="secondary"
          disabled={locked || (saved === DEFAULT_SIDEBAR_TITLE && draft === null)}
          onClick={() => send('')}
        >
          Reset
        </Button>
      </div>
      <p id={hintId} className="type-ui mt-2 mb-0 text-muted">
        Heads the sidebar on wide screens, on every device. Up to {SIDEBAR_TITLE_MAX} characters;
        leave it blank for “{DEFAULT_SIDEBAR_TITLE}”.
        {locked && ' Connect to change.'}
      </p>
      {problem && (
        <p role="alert" className="type-ui mt-2 mb-0 text-status-error">
          {problem}
        </p>
      )}
    </>
  );
}

export interface SettingsScreenProps {
  status: SyncStatus;
  /** `GET /api/sync` (batch 10); null until loaded or when the server is not reached. */
  details?: SyncDetails | null;
  onSyncNow?: () => Promise<SyncOutcome | null>;
  syncing?: boolean;
  /** Opens the conflict view or the Not synced detail from the status. */
  onOpenStatus?: (status: SyncStatus) => void;
  /** The offline queue and read caches (batch 11). */
  queue?: Pick<JournalQueue, 'checkPersistence' | 'requestPersistence'>;
  queueState?: QueueState;
  cache?: Pick<OfflineCache, 'copyMeta'> | null;
  /** About's Version text, `x.y.z (abc1234)`; defaults to this build's (stamped at build time). */
  version?: string;
  /** False offline: the sidebar title is the server's, so its field is locked then. */
  online?: boolean;
  /** Saves the sidebar title (to the server); defaults to this device's copy only. */
  onSaveSidebarTitle?: (raw: string) => Promise<SaveTitleResult>;
}

/** What Settings says about the browser keeping this device's storage (batch 11, task 11.4). */
export const PERSISTENCE_TEXT: Record<Persistence, string> = {
  granted: 'Kept: the browser will not clear it',
  denied: 'May be cleared by the browser when space runs low',
  unsupported: 'This browser cannot promise to keep it',
  unknown: 'Not asked yet (asked with the first queued text)',
};

/** The offline copy's line in Settings. */
export function copyLine(meta: CopyMeta | null): string {
  if (!meta) return 'Not on this device yet';
  const left = meta.skipped > 0 ? `, ${meta.skipped} left out (too large)` : '';
  return `${meta.files} notes${left}, ${when(meta.at)}`;
}

/**
 * Settings: theme setting, sync status and details, app information (app-shell
 * spec, "Settings tab"; task 10.4): last pull, last push, branch head, unpushed
 * count, last error, and Sync now. "Writes disabled: <reason>" when the
 * server has no usable deploy key (the reason only; never the key or its path).
 */
export function SettingsScreen({
  status,
  details = null,
  onSyncNow,
  syncing = false,
  onOpenStatus,
  queue,
  queueState,
  cache = null,
  version = BUILD_VERSION,
  online = true,
  onSaveSidebarTitle = (raw) => saveSidebarTitle({}, raw),
}: SettingsScreenProps) {
  const [result, setResult] = useState<string | null>(null);
  const [copy, setCopy] = useState<CopyMeta | null>(null);
  useEffect(() => {
    void queue?.checkPersistence();
    let alive = true;
    void cache?.copyMeta().then((m) => {
      if (alive) setCopy(m);
    });
    return () => {
      alive = false;
    };
  }, [queue, cache]);
  const queued = queueState?.entries.length ?? 0;
  const persistence = queueState?.persistence ?? 'unknown';
  const disabled = writesLine(details);
  return (
    <>
      <Section title="Appearance">
        <ThemeSwitcher showLabel={false} />
        <p className="type-ui mt-2 mb-0 text-muted">
          System follows your device. Sepia is light only: with Dark in effect it shows Pocket Dark.
        </p>
      </Section>
      <Section title="Sidebar">
        <SidebarTitleField online={online} save={onSaveSidebarTitle} />
      </Section>
      <Section title="Sync">
        <dl className="m-0 border-0 border-t border-solid border-border">
          <Detail term="Status">
            {/* Saved is the dot only, here as everywhere (one status vocabulary). */}
            <StatusIndicator
              status={status}
              className="-my-2 px-0"
              {...(onOpenStatus ? { onOpen: onOpenStatus } : {})}
            />
          </Detail>
          <Detail term="Last pull">{when(details?.lastPullAt)}</Detail>
          <Detail term="Last push">{when(details?.lastPushAt)}</Detail>
          <Detail term="Branch head">
            <span className="font-code">{short(details?.head)}</span>
          </Detail>
          <Detail term="Remote head">
            <span className="font-code">{short(details?.remoteHead)}</span>
          </Detail>
          <Detail term="Not pushed">{details ? String(details.unpushed) : '—'}</Detail>
          <Detail term="Queued">
            {queued > 0 && onOpenStatus ? (
              <button
                type="button"
                onClick={() => onOpenStatus({ kind: 'queued', count: queued })}
                className="type-ui -my-2 min-h-11 cursor-pointer border-0 bg-transparent p-0 text-accent"
              >
                {queued} · Show
              </button>
            ) : (
              String(queued)
            )}
          </Detail>
          <Detail term="Last error">{details?.lastError?.message ?? 'None'}</Detail>
        </dl>
        {disabled && (
          <p role="note" className="type-ui mt-3 mb-0 text-status-error">
            {disabled}
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            variant="secondary"
            disabled={!onSyncNow || syncing}
            onClick={() =>
              void onSyncNow?.().then((res) => {
                if (!res) return;
                setResult(
                  res.kind === 'synced'
                    ? res.changed
                      ? 'Synced. New changes pulled.'
                      : 'Synced. Nothing new.'
                    : res.kind === 'offline'
                      ? 'Could not reach the server.'
                      : res.kind === 'conflict'
                        ? 'Synced, but a note has a conflict.'
                        : res.message,
                );
              })
            }
          >
            {syncing ? 'Syncing…' : 'Sync now'}
          </Button>
          {result && (
            <p role="status" className="type-ui m-0 text-muted">
              {result}
            </p>
          )}
        </div>
      </Section>
      <Section title="Offline">
        <dl className="m-0 border-0 border-t border-solid border-border">
          <Detail term="Notes on this device">{copyLine(copy)}</Detail>
          <Detail term="Storage">
            <span data-persistence={persistence}>{PERSISTENCE_TEXT[persistence]}</span>
          </Detail>
        </dl>
        {queue && persistence !== 'granted' && persistence !== 'unsupported' && (
          <div className="mt-4">
            <Button variant="secondary" onClick={() => void queue.requestPersistence()}>
              Ask the browser to keep it
            </Button>
          </div>
        )}
      </Section>
      <Section title="About">
        <dl className="m-0 border-0 border-t border-solid border-border">
          <Detail term="Version">
            <VersionText label={version} />
          </Detail>
        </dl>
      </Section>
    </>
  );
}
