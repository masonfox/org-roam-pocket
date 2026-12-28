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
  type WallClock,
  type TemplateKind,
} from '@org-roam-pocket/org';
import { Suspense, useId, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { indexQuery } from '../api/queries';
import type { CreateRequest, NotesApi } from '../api/client';
import { Button } from '../components/Button';
import { Icon } from '../components/icons';
import { CREATE_NEEDS_CONNECTION } from '../editor/create-note';
import { lazyWithRetry } from '../loading/lazyWithRetry';
import { CreateOutcome } from './CreateOutcome';
import type { ClaimStatus } from '../sync/status-owner';
import { useWallClock } from './clock';
import { useCreateNote, type Created } from './useCreateNote';

/** The restricted picker for the parent (batch 12): its own chunk. */
const MocPicker = lazyWithRetry<import('../moc/MocPicker').MocPickerProps>(
  () => import('../moc/MocPicker'),
  { message: 'Could not load the picker.' },
);

/** Stands for the ID the server generates, in the preview. */
export const PREVIEW_ID = '(new ID on create)';

/**
 * The title field's words (C35): a person is named, other notes titled. The
 * label is sentence case; `slot` stands for the title in the preview until
 * one is typed.
 */
export function fieldWords(kind: TemplateKind): {
  label: string;
  placeholder: string;
  slot: string;
} {
  switch (kind) {
    case 'person':
      return { label: 'Name', placeholder: 'Full or first name', slot: '‹name›' };
    case 'literature':
      return { label: 'Title', placeholder: 'Title of the book or source', slot: '‹title›' };
    case 'moc':
      return { label: 'Title', placeholder: 'What the map gathers', slot: '‹title›' };
    case 'note':
      return { label: 'Title', placeholder: 'The idea, in a few words', slot: '‹title›' };
  }
}

/** Any valid title: rendered, then swapped for the placeholder. */
export const SAMPLE_TITLE = 'Placeholder';

/** The rendered title line, built from SAMPLE_TITLE so the two cannot drift. */
const SAMPLE_TITLE_LINE = new RegExp(
  `^(#\\+title: )${SAMPLE_TITLE.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}`,
  'mu',
);

/**
 * The preview before a usable title (C35): the template's lines at the clock
 * shown, with `slot` for the title and the file name (batch 8 decision 16: the
 * ID stays `(new ID on create)`).
 */
export function placeholderPreview(
  kind: TemplateKind,
  now: WallClock,
  slot: string,
): { path: string; text: string } {
  const r = renderTemplate(kind, { title: SAMPLE_TITLE, now, id: PREVIEW_ID });
  return {
    path: `${templateOf(kind).folder}${slot}.org`,
    text: r.text.replace(SAMPLE_TITLE_LINE, `$1${slot}`),
  };
}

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
              // Named by its text, the template first (spaces between the
              // parts); offline, why it is disabled is the description.
              aria-describedby={online ? undefined : offline}
              className="flex w-full cursor-pointer items-center gap-3 rounded-lg border border-solid border-border bg-raised p-5 text-left hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span data-card-title className="type-title-sm text-ink wrap-anywhere">
                  {t.label}
                </span>{' '}
                <span data-card-detail className="type-ui font-normal text-muted">
                  {t.detail}
                </span>{' '}
                <span data-card-meta className="font-code fs-12 text-muted wrap-anywhere">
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
  /**
   * The file open in the field the link goes into. As a parent it would be
   * rewritten under that unsaved text, so it is refused.
   */
  openFile?: string | undefined;
}

/** The parent refusal, naming the note. */
export const parentIsOpen = (title: string) =>
  `You are writing in “${title}”, so it can't be the parent here. Choose another, or link them after you save.`;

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
  openFile,
}: TitleStepProps) {
  const t = templateOf(kind);
  const [title, setTitle] = useState(initialTitle);
  const [parent, setParent] = useState<{ id: string; title: string } | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  // The index (already loaded by the shell): who can be a parent, and the root note.
  const indexLoad = useQuery({ ...indexQuery(api), enabled: offerParent && choosing });
  const rootId = indexLoad.data?.root ?? null;
  const clock = useWallClock(now);
  const { state, create, reset } = useCreateNote(api, claimStatus, onCreated);
  const fieldId = useId();
  const hintId = useId();
  const whyId = useId();
  const previewId = useId();
  const problem = titleProblem(kind, title);
  const field = fieldWords(kind);
  // Before a usable title the preview shows the same lines with the title
  // (and the file name) as a placeholder (C35); the ID is never known.
  const rendered = problem
    ? placeholderPreview(kind, clock, field.slot)
    : renderTemplate(kind, { title, now: clock, id: PREVIEW_ID });
  // With a parent, the preview shows the parent line (and top/nest) the file gets.
  const preview = parent
    ? { ...rendered, text: linkNoteText(rendered.text, parent, parent.id === rootId) }
    : rendered;
  const pending = state.kind === 'pending';
  const canCreate = online && !pending && problem === null;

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
    <form onSubmit={submit} className="flex flex-col gap-4" data-title-step={kind}>
      {onBack && (
        <div>
          {/* The quiet back link of the design (C35), as the shell's (C25). */}
          <button
            type="button"
            data-back-templates
            onClick={onBack}
            className="-ml-2 flex min-h-11 min-w-11 cursor-pointer items-center gap-0.5 rounded-md border-0 bg-transparent pr-2 pl-1 type-ui text-muted hover:bg-sunken"
          >
            <Icon name="back" size={18} className="shrink-0" />
            Templates
          </button>
        </div>
      )}
      {/* The chosen template names the step (C35). */}
      <h2 data-display-title className="type-display m-0 text-ink">
        New {t.label.toLowerCase()}
      </h2>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={fieldId} className="type-ui text-muted">
          {field.label}
        </label>
        <input
          id={fieldId}
          type="text"
          autoComplete="off"
          enterKeyHint="done"
          placeholder={field.placeholder}
          // A preview hint, not an error: shown under the field.
          aria-describedby={problem ? hintId : undefined}
          autoFocus={autoFocus}
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            if (state.kind === 'exists' || state.kind === 'error') reset();
          }}
          className="touch-field min-h-11 w-full rounded-md border border-solid border-border bg-sunken px-3 py-2.5 font-reading fs-17 text-ink placeholder:text-muted"
        />
        {problem && (
          <p id={hintId} className="type-ui m-0 text-muted">
            {TITLE_PROBLEMS[problem]}
          </p>
        )}
      </div>
      {offerParent && (
        <div data-parent-field className="flex flex-col items-start gap-1">
          {/* One raised row (C35): "Parent MOC", then the parent or None. It
              opens the picker to choose a parent MOC, or to change it. */}
          <button
            type="button"
            data-parent-row
            onClick={() => {
              setRefused(null);
              setChoosing(true);
            }}
            disabled={pending}
            // Named by its text, then what it does (batch 12's words):
            // "Parent MOC None Choose a parent MOC", "Parent MOC <map> Change".
            className="flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 rounded-md border border-solid border-border bg-raised px-4 py-2.5 text-left hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span className="shrink-0 type-ui text-ink">Parent MOC</span>{' '}
            <span className="flex min-w-0 items-center gap-1 text-muted">
              {parent ? (
                <span
                  data-parent-chosen
                  className="min-w-0 font-reading fs-17 text-ink wrap-anywhere"
                >
                  {parent.title}
                </span>
              ) : (
                <span data-parent-none className="type-ui">
                  None
                </span>
              )}
              <Icon name="chevron" size={18} className="shrink-0" />
            </span>{' '}
            <span className="sr-only">{parent ? 'Change' : 'Choose a parent MOC'}</span>
          </button>
          {parent && (
            <Button
              variant="quiet"
              onClick={() => setParent(null)}
              disabled={pending}
              className="-ml-4"
            >
              Remove
            </Button>
          )}
          {refused !== null && (
            <p role="alert" className="type-ui m-0 text-ink">
              {parentIsOpen(refused)}
            </p>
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
                  if (openFile && node.file === openFile) setRefused(node.title);
                  else setParent({ id: node.id, title: node.title });
                  setChoosing(false);
                }}
                onClose={() => setChoosing(false)}
              />
            </Suspense>
          )}
        </div>
      )}
      {/* "Will write" (C35): the path and the text, shown from the start with
          placeholders until there is a title (batch 8 decision 16 keeps the ID's). */}
      <section aria-labelledby={previewId} className="flex flex-col gap-1.5">
        <h3 id={previewId} className="type-ui m-0 text-muted">
          Will write
        </h3>
        <div
          data-preview
          data-placeholder={problem ? '' : undefined}
          className="flex min-w-0 flex-col rounded-md border border-solid border-border bg-sunken p-3 font-code fs-14 leading-[1.7] text-org-meta"
        >
          <p data-preview-path className="m-0 break-all">
            {preview.path}
          </p>
          <pre
            data-preview-text
            className="m-0 overflow-x-auto font-code fs-14 leading-[1.7] whitespace-pre"
          >
            {preview.text}
          </pre>
        </div>
      </section>
      <div className="mt-2 flex flex-col gap-1.5">
        <Button
          type="submit"
          variant="primary"
          size="large"
          block
          disabled={!canCreate}
          aria-describedby={online ? undefined : whyId}
        >
          {pending ? 'Creating…' : 'Create note'}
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
