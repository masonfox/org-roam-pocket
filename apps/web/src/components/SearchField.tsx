import { useId, useRef, type InputHTMLAttributes } from 'react';
import { Icon } from './icons';

interface SearchFieldProps {
  /** Extra attributes for the input (the quick search's combobox roles and `aria-activedescendant`). */
  inputProps?: InputHTMLAttributes<HTMLInputElement>;
  value: string;
  onChange: (value: string) => void;
  /** Accessible name; also the placeholder unless `placeholder` is given. */
  label?: string;
  placeholder?: string;
  autoFocus?: boolean;
  /** Inside a `Sheet`: the field takes the focus the sheet opens with (`data-autofocus`). */
  sheetFocus?: boolean;
}

/** Search input with a leading icon and a 44px clear button: a raised pill with a 1px border, about 46px tall. */
export function SearchField({
  value,
  onChange,
  label = 'Search notes',
  placeholder,
  autoFocus,
  inputProps,
  sheetFocus = false,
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
        data-autofocus={sheetFocus ? true : undefined}
        {...inputProps}
        value={value}
        placeholder={placeholder ?? label}
        onChange={(e) => onChange(e.target.value)}
        className="touch-field min-h-11 w-full appearance-none rounded-pill border border-solid border-border bg-raised py-3 pr-12 pl-10 type-ui text-ink placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          className="absolute right-0 flex size-11 cursor-pointer items-center justify-center rounded-pill border-0 bg-transparent text-muted"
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
