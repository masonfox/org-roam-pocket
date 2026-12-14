import { useEffect, useRef } from 'react';

export const TOAST_MS = 4000;

interface ToastAction {
  label: string;
  onAction: () => void;
}

interface ToastViewProps {
  message: string;
  action?: ToastAction;
}

/** The toast's dark surface in every theme (theming spec, "Toasts"). Presentational. */
export function ToastView({ message, action }: ToastViewProps) {
  return (
    <div className="flex min-h-12 items-center gap-3 rounded-md bg-toast-surface py-1 pr-1 pl-4 text-toast-ink shadow-sheet">
      <span className="type-ui flex-1 py-2">{message}</span>
      {action && (
        <button
          type="button"
          onClick={action.onAction}
          className="min-h-11 min-w-11 cursor-pointer rounded-md border-0 bg-transparent px-3 type-ui font-semibold text-toast-accent"
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

interface ToastProps extends ToastViewProps {
  onDismiss: () => void;
  /** Milliseconds before dismissing; 4 s by default. */
  duration?: number;
}

/**
 * A transient message above the tab bar (or bottom of the window on wide
 * layouts), dismissed after 4 seconds. Announced politely. Not used for plain
 * saves: those only change the status dot.
 */
export function Toast({ message, action, onDismiss, duration = TOAST_MS }: ToastProps) {
  const dismiss = useRef(onDismiss);
  useEffect(() => {
    dismiss.current = onDismiss;
  }, [onDismiss]);
  useEffect(() => {
    const t = window.setTimeout(() => dismiss.current(), duration);
    return () => window.clearTimeout(t);
  }, [message, duration]);
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom)+12px)] z-30 mx-auto max-w-xl px-[max(16px,env(safe-area-inset-left))] motion-safe:animate-[fade-in_160ms_ease-out] lg:bottom-6"
    >
      <ToastView message={message} {...(action ? { action } : {})} />
    </div>
  );
}
