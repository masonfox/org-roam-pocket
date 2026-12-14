import { useId, useRef } from 'react';
import { Icon } from './icons';

interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  /** Accessible name; also the placeholder unless `placeholder` is given. */
  label?: string;
  placeholder?: string;
  autoFocus?: boolean;
}

/** Search input with a leading icon and a 44px clear button. */
export function SearchField({
  value,
  onChange,
  label = 'Search notes',
  placeholder,
  autoFocus,
}: SearchFieldProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="relative flex items-center">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Icon name="find" size={20} className="pointer-events-none absolute left-3 text-muted" />
      <input
        id={id}
        ref={input}
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        autoFocus={autoFocus}
        value={value}
        placeholder={placeholder ?? label}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-11 w-full appearance-none rounded-md border border-solid border-border bg-sunken py-2.5 pr-12 pl-10 type-ui text-ink placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          className="absolute right-0 flex size-11 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-muted"
          onClick={() => {
            onChange('');
            input.current?.focus();
          }}
        >
          <Icon name="close" size={18} />
        </button>
      )}
    </div>
  );
}
