import { useId, useMemo, useState } from 'react';
import { Sheet } from '../components/Sheet';
import { sanitizeTag } from './commands';

interface TagPromptProps {
  open: boolean;
  /** Existing tags (from the index snapshot), suggested and filtered as you type. */
  tags: readonly string[];
  onPick: (tag: string) => void;
  onClose: () => void;
}

/**
 * The `:#:` tag prompt: a field filtering the existing tags, plus free entry
 * (Enter or the "Add" row) of a new one. What is typed is shown sanitised to
 * org's tag characters, which is what gets written.
 */
export function TagPrompt({ open, tags, onPick, onClose }: TagPromptProps) {
  return (
    <Sheet open={open} onClose={onClose} title="Add tag">
      {/* Remounted on each open so the field starts empty. */}
      {open && <TagPromptBody tags={tags} onPick={onPick} />}
    </Sheet>
  );
}

function TagPromptBody({ tags, onPick }: Pick<TagPromptProps, 'tags' | 'onPick'>) {
  const [text, setText] = useState('');
  const id = useId();
  const typed = sanitizeTag(text);
  const matches = useMemo(() => {
    const q = text.trim().toLowerCase();
    const unique = [...new Set(tags)].sort((a, b) => a.localeCompare(b));
    return q ? unique.filter((t) => t.toLowerCase().includes(q)) : unique;
  }, [tags, text]);
  const isNew = typed !== '' && !tags.includes(typed);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (typed) onPick(typed);
      }}
    >
      <label htmlFor={id} className="sr-only">
        Tag
      </label>
      <input
        id={id}
        type="text"
        enterKeyHint="done"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        placeholder="Tag"
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="touch-field min-h-11 w-full appearance-none rounded-md border border-solid border-border bg-sunken px-3 py-2.5 font-code text-ink placeholder:text-muted"
      />
      <ul className="m-0 mt-2 list-none p-0" aria-label="Tags">
        {isNew && (
          <li>
            <button
              type="submit"
              className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-2 text-left type-ui text-accent hover:bg-sunken"
            >
              Add <span className="font-code text-org-tag">:{typed}:</span>
            </button>
          </li>
        )}
        {matches.map((tag) => (
          <li key={tag}>
            <button
              type="button"
              onClick={() => onPick(tag)}
              className="flex min-h-11 w-full cursor-pointer items-center rounded-md border-0 bg-transparent px-2 text-left font-code text-org-tag hover:bg-sunken"
            >
              :{tag}:
            </button>
          </li>
        ))}
        {matches.length === 0 && !isNew && (
          <li className="type-ui py-2 text-muted">No tags yet. Type one to add it.</li>
        )}
      </ul>
    </form>
  );
}
