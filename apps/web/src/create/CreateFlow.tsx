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
  type TemplateDef,
  type TemplateKind,
} from '@org-roam-pocket/org';
import { lazy, Suspense, useId, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { indexQuery } from '../api/queries';
import type { CreateRequest, NotesApi } from '../api/client';
import { Button } from '../components/Button';
import { Icon } from '../components/icons';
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

/**
 * A card's last line (C34): the folder, then the file tags the template
 * writes, if any (`folder/ · :tag:`). Read from the template table, so a
 * template that writes no filetags (Note, F1) shows its folder alone.
 */
export function templateMeta(t: TemplateDef): string {
  const tags = t.headers.find((h) => h.key === 'filetags')?.value;
  return typeof tags === 'string' && tags !== '' ? `${t.folder} · ${tags}` : t.folder;
}

/**
 * The four template cards (note-creation "Choose a template"; C34): raised,
 * bordered cards, each one button named by its template, then what the
 * template adds, then its folder and file tag. Order, names and detail text
 * come from the template table (batch 8 decision 20, F1).
 */
export function TemplateCards({ online, onChoose, onJournal }: TemplateCardsProps) {
  const offline = useId();
  const cardId = useId();
  return (
    <div>
      <ul aria-label="Templates" className="m-0 flex list-none flex-col gap-3 p-0">
        {TEMPLATES.map((t) => (
          <li key={t.kind}>
            <button
              type="button"
              data-template-card={t.kind}
              onClick={() => onChoose(t.kind)}
              disabled={!online}
              // Named by the template; what it adds, its folder and tag (and,
              // offline, why it is disabled) are the description.
              aria-labelledby={`${cardId}-${t.kind}`}
              aria-describedby={`${cardId}-${t.kind}-detail ${cardId}-${t.kind}-meta${online ? '' : ` ${offline}`}`}
              className="flex w-full cursor-pointer items-center gap-3 rounded-lg border border-solid border-border bg-raised p-5 text-left hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span
                  id={`${cardId}-${t.kind}`}
                  data-card-title
                  className="type-title-sm text-ink wrap-anywhere"
                >
                  {t.label}
                </span>
                <span
                  id={`${cardId}-${t.kind}-detail`}
                  data-card-detail
                  className="type-ui font-normal text-muted"
                >
                  {t.detail}
                </span>
                <span
                  id={`${cardId}-${t.kind}-meta`}
                  data-card-meta
                  className="font-code fs-12 text-muted wrap-anywhere"
                >
                  {templateMeta(t)}
                </span>
              </span>
              <Icon name="chevron" size={20} className="shrink-0 text-muted" />
            </button>
          </li>
        ))}
      </ul>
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
          className="min-h-11 w-full rounded-md border border-solid border-border bg-sunken px-3 py-2.5 font-reading fs-17 text-ink"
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
              <span data-parent-chosen className="font-reading fs-17 text-ink">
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
        <h2 className="type-label m-0 text-muted uppercase">Preview</h2>
        {preview ? (
          <>
            <p data-preview-path className="m-0 font-code fs-14 break-all text-muted">
              {preview.path}
            </p>
            <pre
              data-preview-text
              className="m-0 overflow-x-auto rounded-md border border-solid border-border bg-sunken p-3 font-code fs-14 leading-[1.7] whitespace-pre text-org-meta"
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
