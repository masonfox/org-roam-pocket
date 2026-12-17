/**
 * What a create that wrote nothing tells the user, in one place for the title
 * step and the missing-link sheet: the duplicate (with "Open “X”", or "Link
 * to “X”" from the link picker) or the
 * error sentence.
 */
import { Button } from '../components/Button';
import type { CreateState } from './useCreateNote';

export function CreateOutcome({
  state,
  onOpenExisting,
  existingVerb = 'Open',
  block = false,
}: {
  state: CreateState;
  onOpenExisting: (id: string, title: string) => void;
  /**
   * The duplicate's action: "Open “X”", or from the link picker "Link to “X”"
   * (batch 12, Mason's decision Q76: link the existing note, stay in the editor).
   */
  existingVerb?: 'Open' | 'Link to';
  /** Full-width button (in a sheet). */
  block?: boolean;
}) {
  if (state.kind === 'exists') {
    const existing = state.existing;
    return (
      <div
        role="alert"
        data-duplicate
        className={block ? 'flex flex-col gap-2' : 'flex flex-col items-start gap-2'}
      >
        <p className="type-ui m-0 text-ink">
          {existing
            ? `“${existing.title}” already has this file name (${state.path}). Nothing was created.`
            : `A file named ${state.path} already exists. Nothing was created.`}
        </p>
        {existing && (
          <Button block={block} onClick={() => onOpenExisting(existing.id, existing.title)}>
            {existingVerb} “{existing.title}”
          </Button>
        )}
      </div>
    );
  }
  if (state.kind === 'error') {
    return (
      <p role="alert" className="type-ui m-0 text-status-error">
        {state.message}
      </p>
    );
  }
  return null;
}
