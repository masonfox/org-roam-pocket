import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { CopyMeta, OfflineCache } from '../../offline/cache';
import type { JournalQueue, Persistence, QueueState } from '../../offline/queue';
import type { SyncDetails, SyncOutcome } from '../../api/client';
import { Button } from '../../components/Button';
import { Icon } from '../../components/icons';
import { useWait } from '../../loading/useWait';
import { StatusIndicator } from '../../sync/StatusIndicator';
import { statusLabel, type SyncStatus } from '../../sync/status';
import { FAMILIES } from '../../styles/themes.generated';
import { APPEARANCE_LABELS } from '../../theme/theme';
import { useTheme } from '../../theme/ThemeProvider';
import {
  AppearanceControl,
  familyLabel,
  ThemeSwitcher,
  ThemeTiles,
} from '../../theme/ThemeSwitcher';
import { ScreenRow, ShellBackLink, ShellStatus } from '../chrome';
import { isPlainClick } from '../links';
import { moveFocus } from '../move-focus';
import { SETTINGS_SECTIONS, type SettingsSection, type WideSection } from '../nav';
import {
  DEFAULT_SIDEBAR_TITLE,
  SIDEBAR_TITLE_MAX,
  useSidebarTitle,
  saveSidebarTitle,
  type SaveTitleResult,
} from '../sidebar-title';
import { BUILD_VERSION } from '../version';
import { SectionNav, useSectionNav, WideSectionBlock } from './settings-sections';
import { ShortcutSettings } from './ShortcutSettings';

/** A time as the Settings tab shows it (device locale), or a dash. */
function when(iso: string | null | undefined): string {
  if (!iso) return '—';
  const t = new Date(iso);
  return Number.isNaN(t.getTime())
    ? '—'
    : t.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/**
 * A long time in each month: which month `when` writes widest depends on the locale and font.
 * With tabular digits, any other day or time is no wider.
 */
const SAMPLE_TIMES = Array.from({ length: 12 }, (_, month) =>
  new Date(2000, month, 28, 10, 58).toISOString(),
);

/** A commit id as a short hash, or a dash. */
const short = (rev: string | null | undefined) => (rev ? rev.slice(0, 7) : '—');

/** The writes-disabled line (batch 8 follow-up): the server's reason, never the key. */
export function writesLine(details: SyncDetails | null): string | null {
  if (!details || details.writes.enabled) return null;
  return details.writes.message;
}

function Detail({
  term,
  children,
  className = '',
}: {
  term: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex min-h-11 items-center justify-between gap-4 border-0 border-b border-solid border-border ${className}`}
    >
      <dt className="type-ui text-muted">{term}</dt>
      <dd className="m-0 min-w-0 type-ui wrap-anywhere text-ink">{children}</dd>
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
 * server's, shared by every device; nothing is queued). Text still being typed
 * when the field goes away (the browser's Back on a phone, which fires no blur)
 * is saved as a blur would.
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
  const pending = useRef<{ draft: string | null; save: typeof save; locked: boolean }>({
    draft: null,
    save,
    locked,
  });
  useEffect(() => {
    pending.current = { draft, save, locked };
  });
  useEffect(
    () => () => {
      const last = pending.current;
      if (last.draft !== null && !last.locked) void last.save(last.draft);
    },
    [],
  );
  const send = (raw: string) => {
    pending.current.draft = null;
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
          className="touch-field min-h-11 min-w-0 flex-1 rounded-md border border-solid border-border bg-sunken px-3 py-2.5 font-reading fs-17 text-ink placeholder:text-muted"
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

/** What a Sync now ended in, as Settings says it. */
function syncResult(res: SyncOutcome): string {
  if (res.kind === 'synced') {
    return res.changed ? 'Synced. New changes pulled.' : 'Synced. Nothing new.';
  }
  if (res.kind === 'offline') return 'Could not reach the server.';
  if (res.kind === 'conflict') return 'Synced, but a note has a conflict.';
  return res.message;
}

/** Sync now and, once it ends, what happened. */
function SyncNow({
  onSyncNow,
  syncing,
  offline = false,
  className = '',
}: {
  onSyncNow: (() => Promise<SyncOutcome | null>) | undefined;
  syncing: boolean;
  offline?: boolean;
  className?: string;
}) {
  const [result, setResult] = useState<string | null>(null);
  return (
    <div className={`flex flex-wrap items-center gap-3 ${className}`}>
      <Button
        variant="secondary"
        disabled={!onSyncNow || syncing || offline}
        onClick={() =>
          void onSyncNow?.().then((res) => {
            if (res) setResult(syncResult(res));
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
  );
}

/** The later of the last pull and the last push: when this server last reached the remote. */
function lastSynced(details: SyncDetails | null): string | null {
  const times = [details?.lastPullAt, details?.lastPushAt].filter((t): t is string => Boolean(t));
  return times.sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? null;
}

/**
 * tasks.md 4.2: "Last synced ..." before the first details answer, with no
 * minimum display time. Once any details arrive (even once, kept through a
 * later failed check, 4.1 `known`), the normal line always wins: a later
 * failure never removes what is already known.
 */
function SyncCheckLine({
  details,
  checking,
  failed,
  onRetry,
}: {
  details: SyncDetails | null;
  checking: boolean;
  failed: boolean;
  onRetry?: (() => Promise<SyncOutcome | null>) | undefined;
}) {
  const wait = useWait(checking && !details, 'sync-check');
  if (details) return <>Last synced {when(lastSynced(details))}</>;
  if (failed) {
    return (
      <>
        Could not check sync status.
        {onRetry && (
          <Button variant="quiet" className="ml-2 -my-2" onClick={() => void onRetry()}>
            Retry
          </Button>
        )}
      </>
    );
  }
  if (!checking) return <>Last synced {when(null)}</>;
  return <>{wait !== 'quiet' ? 'Checking sync status…' : ''}</>;
}

/** Why the status card is not simply Saved (app-shell "Status card reasons"). */
function statusReasons(
  status: SyncStatus,
  details: SyncDetails | null,
  online: boolean,
): { text: string; error: boolean }[] {
  const reasons: { text: string; error: boolean }[] = [];
  const disabled = writesLine(details);
  if (disabled) reasons.push({ text: disabled, error: true });
  if (!online) reasons.push({ text: 'Offline. Sync needs a connection.', error: false });
  if (status.kind === 'conflict') {
    reasons.push({ text: 'A note changed in two places. Open the status to choose.', error: true });
  }
  if (status.kind === 'not-synced') {
    reasons.push({
      text: details?.lastError?.message ?? 'Changes are kept but not pushed.',
      error: true,
    });
  }
  if (status.kind === 'queued') {
    reasons.push({ text: `${status.count} waiting to be sent from this device.`, error: false });
  }
  return reasons;
}

/** A group of rows on the phone root, under its label. */
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-5">
      <h2 className="type-label m-0 mb-2 text-muted uppercase">{title}</h2>
      <div className="overflow-hidden rounded-md border border-solid border-border bg-raised [&>*+*]:border-t [&>*+*]:border-solid [&>*+*]:border-border">
        {children}
      </div>
    </section>
  );
}

/** A row that opens a sub-screen: its name, the current value and a chevron. */
function NavRow({
  section,
  onOpen,
  children,
}: {
  section: SettingsSection;
  onOpen: ((section: SettingsSection) => void) | undefined;
  children: ReactNode;
}) {
  return (
    <a
      href={`#/settings/${section}`}
      data-settings-row={section}
      onClick={(e) => {
        if (!onOpen || !isPlainClick(e)) return;
        e.preventDefault();
        onOpen(section);
      }}
      className="flex min-h-12 items-center gap-3 border-0 px-3 py-2 no-underline hover:bg-sunken focus-visible:-outline-offset-2"
    >
      <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3">
        <span className="type-ui text-ink">{SETTINGS_SECTIONS[section]}</span>
        <span className="flex min-w-0 items-center gap-2 type-ui wrap-anywhere text-muted">
          {children}
        </span>
      </span>
      <Icon name="back" size={16} className="shrink-0 rotate-180 text-muted" />
    </a>
  );
}

/** The Appearance row's value: small swatches of the half in effect, the family and Appearance. */
function AppearanceValue() {
  const { appearance, family, previewTheme } = useTheme();
  const current = FAMILIES.find((f) => f.id === family);
  return (
    <>
      <span
        aria-hidden="true"
        data-theme={previewTheme(family)}
        data-testid="appearance-swatches"
        className="flex shrink-0 gap-0.5 rounded-sm border border-solid border-border bg-surface p-1"
      >
        <span className="block size-2.5 rounded-pill bg-ink" />
        <span className="block size-2.5 rounded-pill bg-muted" />
        <span className="block size-2.5 rounded-pill bg-accent" />
      </span>
      <span>
        {current ? familyLabel(current) : family} · {APPEARANCE_LABELS[appearance]}
      </span>
    </>
  );
}

/**
 * The view Settings shows: the one page (1024px and above, and the default),
 * or below that the grouped root or one of its sub-screens.
 */
export type SettingsView = 'page' | 'root' | SettingsSection;

export interface SettingsScreenProps {
  view?: SettingsView;
  /** On the one page, the section the address names: scrolled to and focused. */
  target?: WideSection | null;
  /** The view shown last (kept by the shell), so focus follows drill-in and Back. */
  shownRef?: RefObject<SettingsView | null>;
  /** Opens a sub-screen from the phone root; without it the row is a plain link. */
  onOpenSection?: (section: SettingsSection) => void;
  status: SyncStatus;
  /** `GET /api/sync` (batch 10); null until loaded or when the server is not reached. */
  details?: SyncDetails | null;
  /** The details query's own state (tasks.md 4.1): "Checking..."/"Could not check..." text. */
  checking?: boolean;
  failed?: boolean;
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
 * Settings (app-shell spec, "Settings tab"; task 10.4), by `view`:
 * - `page` (1024px and above): one page with a sticky section nav, then Sync
 *   (status, last synced and Sync now over the details in two columns),
 *   Appearance, Sidebar, Keyboard shortcuts, and Offline beside About; `target` names a section to
 *   go to;
 * - `root`: below that, the status card and grouped rows ("Settings on phones");
 * - a section: that sub-screen alone ("Settings sub-screens").
 * `shownRef` carries the view shown last, so focus follows drill-in and Back.
 * "Writes disabled: <reason>" when the server has no usable deploy key (the
 * reason only; never the key or its path).
 */
export function SettingsScreen({
  view = 'page',
  target = null,
  shownRef,
  onOpenSection,
  status,
  details = null,
  checking = false,
  failed = false,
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
  const title = useSidebarTitle();

  // Drill-in moves focus to the sub-screen's heading; Back, to the row that opened it.
  const heading = useRef<HTMLHeadingElement>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!shownRef) return;
    const was = shownRef.current;
    shownRef.current = view;
    if (was === null || was === view || was === 'page' || view === 'page') return;
    if (view !== 'root') moveFocus(heading.current);
    else moveFocus(root.current?.querySelector<HTMLElement>(`[data-settings-row="${was}"]`));
  }, [view, shownRef]);

  const page = useRef<HTMLDivElement>(null);
  const sections = useSectionNav(page, {
    active: view === 'page',
    target,
    // What can still change the height above a section after the first paint.
    settled: `${details !== null} ${copy !== null}`,
  });

  const note = (
    <p className="type-ui mt-2 mb-0 text-muted">
      System follows your device. Sepia is light only: with Dark in effect it shows Pocket Dark.
      OLED is dark only: with Light in effect it shows Pocket Light.
    </p>
  );
  const appearanceBlock = (
    <>
      <ThemeSwitcher showLabel={false} />
      {note}
    </>
  );
  const sidebarBlock = <SidebarTitleField online={online} save={onSaveSidebarTitle} />;
  const syncRows = (
    <>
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
      <Detail term="Last error" className={view === 'page' ? '@md:col-span-2 border-b-0' : ''}>
        {details?.lastError?.message ?? 'None'}
      </Detail>
    </>
  );
  const syncList = (
    <>
      <dl className="m-0 border-0 border-t border-solid border-border">
        <Detail term="Status">
          {/* Saved is the dot only, here as everywhere (one status vocabulary). */}
          <StatusIndicator
            status={status}
            className="-my-2 px-0"
            {...(onOpenStatus ? { onOpen: onOpenStatus } : {})}
          />
        </Detail>
        {syncRows}
      </dl>
      {disabled && (
        <p role="note" className="type-ui mt-3 mb-0 text-status-error">
          {disabled}
        </p>
      )}
      <SyncNow className="mt-4" onSyncNow={onSyncNow} syncing={syncing} offline={!online} />
    </>
  );
  const offlineBlock = (
    <>
      <dl
        className={`m-0 border-0 border-solid border-border ${view === 'page' ? '[&>div:last-child]:border-b-0' : 'border-t'}`}
      >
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
    </>
  );
  const versionList = (
    <dl className={`m-0 ${view === 'page' ? '[&>div]:border-b-0' : ''}`}>
      <Detail term="Version">
        <VersionText label={version} />
      </Detail>
    </dl>
  );

  // The reasons under the header; a last error is already one of the rows.
  const reasons = statusReasons(status, details, online).filter(
    (r) => !(status.kind === 'not-synced' && r.text === details?.lastError?.message),
  );
  if (view === 'page') {
    return (
      <div ref={page} className="@container">
        <div className="flex flex-col gap-4 @2xl:grid @2xl:grid-cols-[9rem_minmax(0,1fr)] @2xl:gap-8">
          <SectionNav current={sections.current} onChoose={sections.choose} />
          <div className="@container flex min-w-0 flex-col gap-6">
            <WideSectionBlock
              id="sync"
              header={
                <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-1 basis-48 flex-wrap items-center gap-x-3">
                    <StatusIndicator
                      status={status}
                      savedLabel="Saved"
                      className="px-0"
                      {...(onOpenStatus ? { onOpen: onOpenStatus } : {})}
                    />
                    <p className="type-ui m-0 text-muted">
                      <SyncCheckLine
                        details={details}
                        checking={checking}
                        failed={failed}
                        onRetry={onSyncNow}
                      />
                    </p>
                  </div>
                  <SyncNow onSyncNow={onSyncNow} syncing={syncing} offline={!online} />
                </div>
              }
            >
              {/* Always there, so a reason that appears is announced. */}
              <div aria-live="polite">
                {reasons.map((r) => (
                  <p
                    key={r.text}
                    data-status-reason
                    {...(r.text === disabled ? { role: 'note' } : {})}
                    className={`type-ui mt-0 mb-2 wrap-anywhere ${r.error ? 'text-status-error' : 'text-muted'}`}
                  >
                    {r.text}
                  </p>
                ))}
              </div>
              <dl className="m-0 grid grid-cols-1 gap-x-6 @md:grid-cols-2">{syncRows}</dl>
            </WideSectionBlock>
            <WideSectionBlock
              id="appearance"
              header={
                // In em, so large text widens it instead of stacking the three options.
                <div className="type-ui w-[18em] max-w-full">
                  <AppearanceControl />
                </div>
              }
            >
              <ThemeTiles />
              {note}
            </WideSectionBlock>
            <WideSectionBlock id="sidebar">{sidebarBlock}</WideSectionBlock>
            {/* 1024px and above only, as the shortcuts are: phones have no sub-screen for it. */}
            <WideSectionBlock id="shortcuts">
              <ShortcutSettings />
            </WideSectionBlock>
            <div className="grid grid-cols-1 items-start gap-6 @md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <WideSectionBlock id="offline">{offlineBlock}</WideSectionBlock>
              <WideSectionBlock id="about">{versionList}</WideSectionBlock>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (view !== 'root') {
    const blocks = {
      appearance: appearanceBlock,
      sidebar: sidebarBlock,
      sync: syncList,
      offline: offlineBlock,
    };
    return (
      <>
        <ScreenRow className="mb-2">
          <ShellBackLink />
          <ShellStatus />
        </ScreenRow>
        <h1
          ref={heading}
          tabIndex={-1}
          data-settings-heading
          className="type-title-sm m-0 mb-4 text-ink"
        >
          {SETTINGS_SECTIONS[view]}
        </h1>
        {blocks[view]}
      </>
    );
  }

  const copySummary = copy
    ? `${copy.files} notes${persistence === 'granted' ? ' · Kept' : ''}`
    : 'Not on this device yet';
  return (
    <div ref={root}>
      <div
        data-status-card
        className="rounded-md border border-solid border-border bg-raised px-3 py-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <StatusIndicator
              status={status}
              savedLabel="Saved"
              className="px-0"
              {...(onOpenStatus ? { onOpen: onOpenStatus } : {})}
            />
            {/* As wide as a full time from the first paint: if the line grew when the details
                arrived, "Sync now" would wrap and move the rows under a tap. */}
            <p className="type-ui m-0 grid text-muted tabular-nums">
              <span className="col-start-1 row-start-1">
                <SyncCheckLine
                  details={details}
                  checking={checking}
                  failed={failed}
                  onRetry={onSyncNow}
                />
              </span>
              {SAMPLE_TIMES.map((time) => (
                <span
                  key={time}
                  aria-hidden="true"
                  data-sizer={`Last synced ${when(time)}`}
                  className="invisible col-start-1 row-start-1 after:content-[attr(data-sizer)]"
                />
              ))}
            </p>
          </div>
          <SyncNow onSyncNow={onSyncNow} syncing={syncing} offline={!online} />
        </div>
        {/* Always there, so a reason that appears is announced. */}
        <div aria-live="polite">
          {statusReasons(status, details, online).map((r) => (
            <p
              key={r.text}
              data-status-reason
              className={`type-ui mt-2 mb-0 wrap-anywhere ${r.error ? 'text-status-error' : 'text-muted'}`}
            >
              {r.text}
            </p>
          ))}
        </div>
      </div>
      <Group title="Display">
        <NavRow section="appearance" onOpen={onOpenSection}>
          <AppearanceValue />
        </NavRow>
        <NavRow section="sidebar" onOpen={onOpenSection}>
          {title}
        </NavRow>
      </Group>
      <Group title="Data">
        <NavRow section="sync" onOpen={onOpenSection}>
          {statusLabel(status)}
        </NavRow>
        <NavRow section="offline" onOpen={onOpenSection}>
          {copySummary}
        </NavRow>
      </Group>
      <Group title="About">
        <div className="px-3 [&_dl>div]:border-b-0">{versionList}</div>
      </Group>
    </div>
  );
}
