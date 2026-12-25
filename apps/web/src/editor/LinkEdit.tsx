import { linkIdOf } from '@org-roam-pocket/org';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { IndexNode } from '../api/client';
import { Button } from '../components/Button';
import { Icon } from '../components/icons';
import type { LinkEdit, LinkEditChange, LinkTarget } from './link-insert';
import { detectUrl } from './link-url';

export const EDIT_LINK_TITLE = 'Edit link';
export const PICK_NOTE_INSTEAD = 'Link to a note instead';

export const FIELD =
  'touch-field min-h-11 w-full appearance-none rounded-pill border border-solid border-border bg-raised px-4 py-3 type-ui text-ink placeholder:text-muted';

/** The sheet title row's Remove: the link goes, its description stays as plain text. */
export function RemoveLinkButton({ onRemove }: { onRemove: () => void }) {
  return (
    <Button variant="quiet" data-remove-link onClick={onRemove}>
      Remove
    </Button>
  );
}

interface LinkEditBodyProps {
  edit: LinkEdit;
  /** The index snapshot's nodes (null while it loads or after it failed): an `id:` target is shown as its note's title. */
  nodes: readonly IndexNode[] | null;
  onEdit: (change: LinkEditChange) => void;
  onCancel: () => void;
  /** The note search that "Link to a note instead" shows (the picker's body without the web link). */
  renderNotes: (onPick: (target: LinkTarget) => void) => ReactNode;
}

/**
 * The "Edit link" sheet's content (specs/link-picker "Edit an existing
 * link"): the target and the text of the link under the cursor, Save and
 * Cancel, and a way to switch the target to a note. A separate small
 * component, so the insert picker's states stay as they were.
 */
export function LinkEditBody({ edit, nodes, onEdit, onCancel, renderNotes }: LinkEditBodyProps) {
  const id = useId();
  const noteId = edit.path.startsWith('id:') ? edit.path.slice(3) : null;
  const noteTitle = useMemo(
    () => (noteId === null ? null : (nodes?.find((n) => linkIdOf(n) === noteId)?.title ?? null)),
    [nodes, noteId],
  );
  // An untouched `id:` target is shown as the note's title (its raw path
  // until the index has it); typing in the field replaces it.
  const [typed, setTyped] = useState<string | null>(null);
  // While the index loads the title is unknown: the field stays empty (with a
  // placeholder) rather than showing the raw `id:` path.
  const loadingTitle = noteId !== null && noteTitle === null && nodes === null;
  const initial = noteId !== null ? (noteTitle ?? (loadingTitle ? '' : edit.path)) : edit.path;
  const shown = typed ?? initial;
  // Typing the same text back is not a change: the note stays linked by its ID.
  // Stray leading or trailing spaces do not count as a change either.
  const untouched = typed === null || typed.trim() === initial.trim();
  const [text, setText] = useState(edit.description ?? '');
  const [picking, setPicking] = useState(false);
  // Switching between the form and the note search unmounts the button that was
  // pressed: focus goes to the new view's first field instead of falling to the page.
  const root = useRef<HTMLDivElement>(null);
  const switched = useRef(false);
  useEffect(() => {
    if (!switched.current) {
      switched.current = true;
      return;
    }
    root.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }, [picking]);
  const canSave = shown.trim() !== '' || (loadingTitle && typed === null);

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    let target: LinkTarget;
    if (untouched) {
      target =
        noteId !== null ? { id: noteId, description: text } : { url: edit.path, description: text };
    } else {
      target = { url: detectUrl(shown) ?? shown.trim(), description: text };
    }
    onEdit({ kind: 'save', target });
  };

  if (picking) {
    return (
      <div ref={root} className="flex min-h-0 flex-col gap-2">
        <div className="shrink-0">
          <Button
            variant="quiet"
            data-back-to-edit
            icon={<Icon name="back" size={18} />}
            onClick={() => setPicking(false)}
          >
            Back to edit
          </Button>
        </div>
        {renderNotes((picked) => {
          // The text stays; a link that had none gets the note's title.
          const kept = text.trim() === '' ? picked.description : text;
          onEdit({ kind: 'save', target: { ...picked, description: kept } });
        })}
      </div>
    );
  }

  return (
    <div ref={root} className="flex min-h-0 flex-col">
      <form onSubmit={save} className="flex min-h-0 flex-col gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-target`} className="type-label text-muted uppercase">
            Target
          </label>
          <input
            id={`${id}-target`}
            type="text"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            data-autofocus
            placeholder={loadingTitle ? 'Loading note…' : undefined}
            value={shown}
            onChange={(e) => setTyped(e.target.value)}
            className={FIELD}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-text`} className="type-label text-muted uppercase">
            Text
          </label>
          <input
            id={`${id}-text`}
            type="text"
            autoComplete="off"
            enterKeyHint="done"
            placeholder="Shown instead of the link"
            value={text}
            onChange={(e) => setText(e.target.value)}
            className={FIELD}
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!canSave}>
            Save
          </Button>
        </div>
        <div className="flex flex-col gap-1">
          <h3 className="type-label m-0 text-muted uppercase">Or link to a note instead</h3>
          <button
            type="button"
            data-pick-note-instead
            onClick={() => setPicking(true)}
            className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-2 text-left type-ui text-accent hover:bg-sunken"
          >
            <Icon name="find" size={18} />
            {PICK_NOTE_INSTEAD}
          </button>
        </div>
      </form>
    </div>
  );
}
