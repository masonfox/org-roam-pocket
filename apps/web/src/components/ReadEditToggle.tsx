import { SegmentedControl } from './SegmentedControl';

export type NoteMode = 'read' | 'edit';

const OPTIONS = [
  { value: 'read', label: 'Read' },
  { value: 'edit', label: 'Edit' },
] as const;

interface ReadEditToggleProps {
  mode: NoteMode;
  onChange: (mode: NoteMode) => void;
}

/**
 * Read and Edit are one surface with a toggle (app-shell spec, "Read and Edit
 * are one surface"). Keeping the scroll position when toggling belongs to the
 * note screen (batches 4 and 6). A compact pill sized to its labels, so it
 * fits the note's header row beside the status and the "…" menu (C25).
 */
export function ReadEditToggle({ mode, onChange }: ReadEditToggleProps) {
  return (
    <div className="w-max">
      <SegmentedControl
        compact
        label="Note mode"
        name="note-mode"
        options={OPTIONS}
        value={mode}
        onChange={onChange}
      />
    </div>
  );
}
