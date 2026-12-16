/**
 * Batch 8 (task 8.2): template choice and the title step, shared by the New
 * tab (as routes), Find's and the link picker's "Create note" and the
 * missing-link sheet (in a sheet).
 *
 * The title step previews the file path and text with the same
 * `renderTemplate` the API writes with, at the device's wall clock shown;
 * Create sends that same clock, so the written file equals the preview apart
 * from the generated ID (note-creation "Preview matches output").
 */
import {
  renderTemplate,
  TEMPLATES,
  templateOf,
  titleProblem,
  TITLE_PROBLEMS,
  type TemplateKind,
} from '@org-roam-pocket/org';
import { useId, useState, type FormEvent } from 'react';
import type { CreateRequest, NotesApi } from '../api/client';
import { Button } from '../components/Button';
import { Icon } from '../components/icons';
import { ListRow, RowList } from '../components/ListRow';
import { CREATE_NEEDS_CONNECTION } from '../editor/create-note';
import type { StatusUpdate } from '../sync/status';
import { useWallClock } from './clock';
import { useCreateNote, type Created } from './useCreateNote';

/** Stands for the ID the server generates, in the preview. */
export const PREVIEW_ID = '(new ID on create)';

/** "Or add a topic to today's journal" until batch 9 builds it. */
export const JOURNAL_LATER = "Adding a topic to today's journal arrives in a later build.";

interface TemplateCardsProps {
  online: boolean;
  onChoose: (kind: TemplateKind) => void;
  /** The New tab also offers the journal shortcut (a stub until batch 9). */
  journal?: boolean;
}

/** The four template cards with their folders (note-creation "Choose a template"). */
export function TemplateCards({ online, onChoose, journal = false }: TemplateCardsProps) {
  const offline = useId();
  const journalWhy = useId();
  return (
    <div>
      <RowList label="Templates">
        {TEMPLATES.map((t) => (
          <ListRow
            key={t.kind}
            title={t.label}
            type={t.kind}
            detail={`${t.folder} · ${t.detail}`}
            onSelect={() => onChoose(t.kind)}
            disabled={!online}
          />
        ))}
      </RowList>
      {!online && (
        <p id={offline} data-why className="type-ui m-0 mt-2 text-muted">
          {CREATE_NEEDS_CONNECTION}
        </p>
      )}
      {journal && (
        <div className="mt-6 flex flex-col items-start">
          <Button variant="quiet" disabled aria-describedby={journalWhy} className="-ml-4">
            Or add a topic to today&rsquo;s journal
          </Button>
          <p id={journalWhy} className="type-ui m-0 text-muted">
            {JOURNAL_LATER}
          </p>
        </div>
      )}
    </div>
  );
}

export interface TitleStepProps {
  api: NotesApi;
  kind: TemplateKind;
  initialTitle?: string;
  online: boolean;
  onStatus?: ((s: StatusUpdate) => void) | undefined;
  onCreated: (note: Created) => void;
  /** Open the note that already has the file name. */
  onOpenExisting: (id: string) => void;
  /** Back to the template cards. */
  onBack?: () => void;
  /** Rewrite a `roam:` link in the same commit (task 8.4). */
  roam?: CreateRequest['roam'];
  /** Device-local clock; injectable for tests. */
  now?: () => Date;
  autoFocus?: boolean;
}

/** The title field, the preview of path and text, and Create. */
export function TitleStep({
  api,
  kind,
  initialTitle = '',
  online,
  onStatus,
  onCreated,
  onOpenExisting,
  onBack,
  roam,
  now,
  autoFocus = true,
}: TitleStepProps) {
  const t = templateOf(kind);
  const [title, setTitle] = useState(initialTitle);
  const clock = useWallClock(now);
  const { state, create, reset } = useCreateNote(api, onStatus, onCreated);
  const fieldId = useId();
  const hintId = useId();
  const whyId = useId();
  const problem = titleProblem(kind, title);
  const preview = problem ? null : renderTemplate(kind, { title, now: clock, id: PREVIEW_ID });
  const pending = state.kind === 'pending';
  const canCreate = online && !pending && preview !== null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!canCreate) return;
    void create({ kind, title, now: clock, ...(roam ? { roam } : {}) });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" data-title-step={kind}>
      {onBack && (
        <div>
          <Button
            variant="quiet"
            onClick={onBack}
            className="-ml-4"
            icon={<Icon name="back" size={20} />}
          >
            Templates
          </Button>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={fieldId} className="type-label text-muted uppercase">
          {t.label} title
        </label>
        <input
          id={fieldId}
          type="text"
          autoComplete="off"
          enterKeyHint="done"
          // A preview hint, not an error: shown under the field.
          aria-describedby={problem ? hintId : undefined}
          autoFocus={autoFocus}
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            if (state.kind === 'exists' || state.kind === 'error') reset();
          }}
          className="min-h-11 w-full rounded-md border border-solid border-border bg-sunken px-3 py-2.5 font-reading text-[17px] text-ink"
        />
        {problem && (
          <p id={hintId} className="type-ui m-0 text-muted">
            {TITLE_PROBLEMS[problem]}
          </p>
        )}
      </div>
      <section aria-label="Preview" className="flex flex-col gap-1.5">
        <h3 className="type-label m-0 text-muted uppercase">Preview</h3>
        {preview ? (
          <>
            <p data-preview-path className="m-0 font-code text-[14px] text-muted">
              {preview.path}
            </p>
            <pre
              data-preview-text
              className="m-0 overflow-x-auto rounded-md border border-solid border-border bg-sunken p-3 font-code text-[14px] leading-6 whitespace-pre text-org-meta"
            >
              {preview.text}
            </pre>
          </>
        ) : (
          <p className="type-ui m-0 text-muted">
            {t.folder}… · the preview appears once the title is set
          </p>
        )}
      </section>
      <div className="flex flex-col items-start gap-1.5">
        <Button
          type="submit"
          variant="primary"
          disabled={!canCreate}
          aria-describedby={online ? undefined : whyId}
        >
          {pending ? 'Creating…' : 'Create'}
        </Button>
        {!online && (
          <p id={whyId} data-why className="type-ui m-0 text-muted">
            {CREATE_NEEDS_CONNECTION}
          </p>
        )}
      </div>
      {state.kind === 'exists' && (
        <div role="alert" data-duplicate className="flex flex-col items-start gap-2">
          <p className="type-ui m-0 text-ink">
            {state.existing
              ? `“${state.existing.title}” already has this file name (${state.path}). Nothing was created.`
              : `A file named ${state.path} already exists. Nothing was created.`}
          </p>
          {state.existing && (
            <Button onClick={() => state.existing && onOpenExisting(state.existing.id)}>
              Open “{state.existing.title}”
            </Button>
          )}
        </div>
      )}
      {state.kind === 'error' && (
        <p role="alert" className="type-ui m-0 text-status-error">
          {state.message}
        </p>
      )}
    </form>
  );
}

interface CreateFlowProps extends Omit<TitleStepProps, 'kind' | 'onBack'> {
  /** Start at the title step for this template (skip the cards). */
  kind?: TemplateKind;
}

/** Cards, then the title step, in one place (the sheets use it). */
export function CreateFlow({ kind: start, ...rest }: CreateFlowProps) {
  const [kind, setKind] = useState<TemplateKind | null>(start ?? null);
  if (kind === null) return <TemplateCards online={rest.online} onChoose={setKind} />;
  return <TitleStep key={kind} kind={kind} onBack={() => setKind(null)} {...rest} />;
}
