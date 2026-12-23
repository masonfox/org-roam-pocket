import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger' | 'danger-solid';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-on-accent border-accent hover:opacity-90',
  secondary: 'bg-raised text-ink border-border hover:bg-sunken',
  quiet: 'bg-transparent text-accent border-transparent hover:bg-sunken',
  danger: 'bg-raised text-status-error border-border hover:bg-sunken',
  'danger-solid': 'bg-status-error text-on-error border-status-error hover:opacity-90',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  icon?: ReactNode;
  /** Stretch to the container width. */
  block?: boolean;
  /** `large`: 48px tall, for a sheet's full-width actions (C31). Default 44px. */
  size?: 'default' | 'large';
}

/** Buttons: primary (accent), secondary, quiet (text) and danger. Pills (`--radius-pill`), always at least 44px. */
export function Button({
  variant = 'secondary',
  icon,
  block = false,
  size = 'default',
  className = '',
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex ${size === 'large' ? 'min-h-12' : 'min-h-11'} min-w-11 cursor-pointer items-center justify-center gap-2 rounded-pill border px-4 type-ui motion-safe:transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        block ? 'w-full' : ''
      } ${VARIANTS[variant]} ${className}`}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
}
