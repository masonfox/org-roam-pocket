import { useId } from 'react';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  /** Accessible name of the group, e.g. "Theme". */
  label: string;
  /** Show the group label above the control (otherwise it is screen-reader only). */
  showLabel?: boolean;
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  name?: string;
  /**
   * A compact control (the Read/Edit toggle): one row, a track about 36px tall
   * whose segments still take 44px, reaching 4px past the track above and below;
   * its labels are 14px UI text (C25, C39).
   */
  compact?: boolean;
}

/**
 * A row of mutually exclusive options built on native radio inputs, so arrow
 * keys, labels and form semantics come for free. A sunken pill track with a
 * raised pill thumb on the selected option (`--radius-pill`; no shadow: the
 * design's one elevation is the sheet's). Each segment's hit area is at least
 * 44px tall. Used by the theme switcher, Find and the Read/Edit toggle.
 */
export function SegmentedControl<T extends string>({
  label,
  showLabel = false,
  options,
  value,
  onChange,
  name,
  compact = false,
}: SegmentedControlProps<T>) {
  const autoName = useId();
  const group = name ?? autoName;
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className={showLabel ? 'type-label mb-2 text-muted uppercase' : 'sr-only'}>
        {label}
      </legend>
      <div className={`flex rounded-pill bg-sunken ${compact ? 'px-0.5' : 'flex-wrap p-1'}`}>
        {options.map((opt) => {
          const checked = opt.value === value;
          return (
            <label
              key={opt.value}
              className={`relative flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-pill has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${
                compact ? '-my-1' : 'basis-[5.5em]'
              }`}
            >
              <span
                className={`flex w-full items-center justify-center rounded-pill px-3 type-ui whitespace-nowrap motion-safe:transition-colors ${
                  compact ? 'min-h-8 fs-14' : 'min-h-11'
                } ${checked ? 'bg-raised text-ink' : 'text-muted'}`}
              >
                {/* Covers the whole label (the 44px hit area), inside the face. */}
                <input
                  type="radio"
                  className="absolute inset-0 m-0 cursor-pointer appearance-none opacity-0"
                  name={group}
                  value={opt.value}
                  checked={checked}
                  onChange={() => onChange(opt.value)}
                />
                {opt.label}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
