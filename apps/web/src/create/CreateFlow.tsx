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
  linkNoteText,
  renderTemplate,
  TEMPLATES,
  templateOf,
  titleProblem,
  TITLE_PROBLEMS,
  type TemplateKind,
} from '@org-roam-pocket/org';
import { lazy, Suspense, useId, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { indexQuery } from '../api/queries';
import type { CreateRequest, NotesApi } from '../api/client';
import { Button } from '../components/Button';
import { Icon } from '../components/icons';
import { ListRow, RowList } from '../components/ListRow';
import { CREATE_NEEDS_CONNECTION } from '../editor/create-note';
import { CreateOutcome } from './CreateOutcome';
import type { ClaimStatus } from '../sync/status-owner';
import { useWallClock } from './clock';
import { useCreateNote, type Created } from './useCreateNote';

/** The restricted picker for the parent (batch 12): its own chunk. */
const MocPicker = lazy(() => import('../moc/MocPicker'));

/** Stands for the ID the server generates, in the preview. */
export const PREVIEW_ID = '(new ID on create)';

interface TemplateCardsProps {
  online: boolean;
  onChoose: (kind: TemplateKind) => void;
  /** The New tab also offers the journal shortcut: Today with the new-topic field open. */
  onJournal?: () => void;
}

/** The four template cards with their folders (note-creation "Choose a template"). */
export function TemplateCards({ online, onChoose, onJournal }: TemplateCardsProps) {
  const offline = useId();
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
      {onJournal && (
        <div className="mt-6 flex flex-col items-start">
          {/* Offline too: the text is queued (batch 11, offline-queue "Create note offline"). */}
          <Button variant="quiet" onClick={onJournal} className="-ml-4">
            Or add a topic to today&rsquo;s journal
          </Button>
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
  /** Shows the create's Saving on the shell's status (see useCreateNote). */
  claimStatus?: ClaimStatus | undefined;
  onCreated: (note: Created) => void;
  /** Open (or, from the link picker, link) the note that already has the file name. */
  onOpenExisting: (id: string, title: string) => void;
  existingVerb?: 'Open' | 'Link to';
  /**
   * Offer an optional parent MOC (batch 12, task 12.3; note-creation
   * "Optional parent on create"). Default: whenever no roam link is rewritten.
   */
  offerParent?: boolean;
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
  claimStatus,
  onCreated,
  onOpenExisting,
  onBack,
  roam,
  now,
  autoFocus = true,
  existingVerb = 'Open',
  offerParent = !roam,
}: TitleStepProps) {
  const t = templateOf(kind);
  const [title, setTitle] = useState(initialTitle);
  const [parent, setParent] = useState<{ id: string; title: string } | null>(null);
  const [choosing, setChoosing] = useState(false);
  // The index (already loaded by the shell): who can be a parent, and the root note.
  const indexLoad = useQuery({ ...indexQuery(api), enabled: offerParent && choosing });
  const rootId = indexLoad.data?.root ?? null;
  const clock = useWallClock(now);
  const { state, create, reset } = useCreateNote(api, claimStatus, onCreated);
  const fieldId = useId();
  const hintId = useId();
  const whyId = useId();
  const problem = titleProblem(kind, title);
  const rendered = problem ? null : renderTemplate(kind, { title, now: clock, id: PREVIEW_ID });
  // With a parent, the preview shows the parent line (and top/nest) the file gets.
  const preview =
    rendered && parent
      ? { ...rendered, text: linkNoteText(rendered.text, parent, parent.id === rootId) }
      : rendered;
  const pending = state.kind === 'pending';
  const canCreate = online && !pending && preview !== null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!canCreate) return;
    void create({
      kind,
      title,
      now: clock,
      ...(roam ? { roam } : {}),
      ...(parent ? { parent: { mocId: parent.id } } : {}),
    });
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
      {offerParent && (
        <div data-parent-field className="flex flex-col items-start gap-1.5">
          <span className="type-label text-muted uppercase">Parent MOC (optional)</span>
          {parent ? (
            <div className="flex flex-wrap items-center gap-2">
              <span data-parent-chosen className="font-reading text-[17px] text-ink">
                {parent.title}
              </span>
              <Button variant="quiet" onClick={() => setChoosing(true)} disabled={pending}>
                Change
              </Button>
              <Button variant="quiet" onClick={() => setParent(null)} disabled={pending}>
                Remove
              </Button>
            </div>
          ) : (
            <Button variant="secondary" onClick={() => setChoosing(true)} disabled={pending}>
              Choose a parent MOC
            </Button>
          )}
          {choosing && (
            <Suspense fallback={null}>
              <MocPicker
                mode="parent"
                nodes={indexLoad.data?.nodes ?? null}
                rootId={rootId}
                noteId=""
                viewed={[]}
                indexError={indexLoad.isError}
                onRetryIndex={() => void indexLoad.refetch()}
                onPick={(node) => {
                  setParent({ id: node.id, title: node.title });
                  setChoosing(false);
                }}
                onClose={() => setChoosing(false)}
              />
            </Suspense>
          )}
        </div>
      )}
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
      <CreateOutcome state={state} onOpenExisting={onOpenExisting} existingVerb={existingVerb} />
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
