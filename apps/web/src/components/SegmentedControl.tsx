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
}

/**
 * A row of mutually exclusive options built on native radio inputs, so arrow
 * keys, labels and form semantics come for free. Each segment is at least 44px
 * tall. Used by the theme switcher and the Read/Edit toggle.
 */
export function SegmentedControl<T extends string>({
  label,
  showLabel = false,
  options,
  value,
  onChange,
  name,
}: SegmentedControlProps<T>) {
  const autoName = useId();
  const group = name ?? autoName;
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className={showLabel ? 'type-label mb-2 text-muted uppercase' : 'sr-only'}>
        {label}
      </legend>
      <div className="flex flex-wrap rounded-md bg-sunken p-1">
        {options.map((opt) => {
          const checked = opt.value === value;
          return (
            <label
              key={opt.value}
              className={`relative flex min-h-11 flex-1 basis-[5.5em] cursor-pointer items-center justify-center rounded-[8px] px-3 type-ui whitespace-nowrap motion-safe:transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${
                checked ? 'bg-raised text-ink shadow-[0_1px_2px_var(--border)]' : 'text-muted'
              }`}
            >
              <input
                type="radio"
                className="absolute inset-0 m-0 cursor-pointer appearance-none opacity-0"
                name={group}
                value={opt.value}
                checked={checked}
                onChange={() => onChange(opt.value)}
              />
              {opt.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
