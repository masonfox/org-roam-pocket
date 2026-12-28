/**
 * Lazy code that can fail and retry (design.md D10): wraps a dynamic import
 * with a local error boundary. `React.lazy` remembers a failed import
 * forever, so Retry makes a brand new `lazy()` (and so a brand new import)
 * rather than reusing the rejected one.
 */
import {
  Component,
  Suspense,
  createRef,
  lazy,
  useEffect,
  useMemo,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import { FocusSentinel, claimFocusSentinel } from './focusSentinel';

export type Loader<P> = () => Promise<{ default: ComponentType<P> }>;

interface BoundaryProps {
  message: string;
  onRetry: () => void;
  onError?: (() => void) | undefined;
  children: ReactNode;
}
interface BoundaryState {
  failed: boolean;
}

/**
 * Catches a failed dynamic import; Retry both resets the fallback and asks
 * for a new import. A persistent focus sentinel (rendered either way, never
 * itself removed by a retry/success/repeated-failure swap) is claimed right
 * before the swap that would otherwise drop focus to `<body>`
 * (loading-feedback spec).
 */
class RetryBoundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { failed: false };
  private mounted = false;
  private sentinelRef = createRef<HTMLSpanElement>();
  private buttonRef = createRef<HTMLButtonElement>();

  override componentDidMount(): void {
    this.mounted = true;
  }

  override componentDidUpdate(_prevProps: BoundaryProps, prevState: BoundaryState): void {
    // A later failure (repeated Retry) shows a fresh button: give it focus
    // so the alert is both announced and immediately actionable, rather
    // than leaving focus wherever it last landed (often the sentinel).
    if (this.state.failed && !prevState.failed) {
      this.buttonRef.current?.focus();
    }
  }

  override componentWillUnmount(): void {
    this.mounted = false;
  }

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  // No console noise for an import failure the UI already explains.
  override componentDidCatch(): void {
    this.props.onError?.();
  }

  private retry = (): void => {
    if (!this.mounted) return;
    // Claim the sentinel before the button unmounts: removing the focused
    // element drops focus to <body> otherwise (loading-feedback spec), and
    // once the button is gone it is too late to redirect focus cleanly.
    claimFocusSentinel(this.sentinelRef);
    this.setState({ failed: false });
    this.props.onRetry();
  };

  override render(): ReactNode {
    return (
      <>
        <FocusSentinel ref={this.sentinelRef} />
        {this.state.failed ? (
          <div role="alert" data-retry-failed>
            <p>{this.props.message}</p>
            <button type="button" ref={this.buttonRef} onClick={this.retry}>
              Retry
            </button>
          </div>
        ) : (
          this.props.children
        )}
      </>
    );
  }
}

export interface LazyWithRetryOptions {
  /** Shown, with Retry, when the import fails (loading-feedback "Failure is not loading"). */
  message?: string;
  /** The Suspense fallback while the code loads; a caller keeping its own content passes null. */
  fallback?: ReactNode;
  /**
   * Called every time the loaded component renders (so once code is ready,
   * and again on each later render): an owner above this component's
   * `Suspense` uses it to know when to stop showing its own wait, without
   * a second signal from inside the lazy chunk (tasks.md 2.1).
   */
  onReady?: () => void;
  /**
   * Called once when an import fails (and again on each later failed
   * retry): an owner keeping its own content mounted during the wait
   * (tasks.md 3.2) uses it to know when to stop hiding that content and
   * show this component's own failure message instead.
   */
  onError?: () => void;
}

/** Notices when its children actually render: only once code has loaded can this run. */
function ReadyNotice({
  onReady,
  children,
}: {
  onReady?: (() => void) | undefined;
  children: ReactNode;
}) {
  useEffect(() => {
    onReady?.();
  });
  return children;
}

/**
 * `React.lazy(loader)` with Retry: on failure, shows `message` and a Retry
 * button in place of the fallback/content; Retry discards the failed
 * `lazy()` and makes a new one, so the dynamic import runs again. Nothing
 * from a retry opens once this component has unmounted.
 */
export function lazyWithRetry<P extends object>(
  loader: Loader<P>,
  options: LazyWithRetryOptions = {},
): ComponentType<P> {
  const { message = 'Could not load.', fallback = null, onReady, onError } = options;
  return function LazyWithRetry(props: P) {
    const [attempt, setAttempt] = useState(0);
    // A new lazy() per attempt: the previous one's rejected promise is never reused.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `attempt` forces a new lazy() on retry
    const Lazy = useMemo(() => lazy(loader), [attempt]);
    return (
      <RetryBoundary message={message} onRetry={() => setAttempt((n) => n + 1)} onError={onError}>
        <Suspense fallback={fallback}>
          <ReadyNotice onReady={onReady}>
            <Lazy key={attempt} {...props} />
          </ReadyNotice>
        </Suspense>
      </RetryBoundary>
    );
  };
}
