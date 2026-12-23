import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons';

interface SheetPanelProps {
  title: string;
  titleId?: string;
  /** A label-caps line above the title (the missing-link sheet's, C31); not part of the name. */
  eyebrow?: string | undefined;
  /** A larger serif title (24px) for a sheet that is a decision on its own (C31). */
  large?: boolean | undefined;
  onClose?: () => void;
  /** A control beside the close button in the title row (the edit-link sheet's Remove). */
  action?: ReactNode;
  /** From the `md` breakpoint up, drawn as a dialog: no grab handle, all corners rounded. */
  adaptive?: boolean;
  /**
   * A layout of its own, drawn without the corner close button:
   * `actions` (section-actions' `⋯`): title with `subtitle` under it and a
   * hairline; the handle and header swipe down to close; the caller supplies
   * its own Cancel. `confirm`: a small centred dialog at every width.
   */
  layout?: 'actions' | 'confirm' | undefined;
  /** The muted line under the title (`layout="actions"`). */
  subtitle?: string | undefined;
  /** The subtitle's id, so the dialog can name it as its description. */
  subtitleId?: string;
  /**
   * The content is a flex column, so a child with `min-h-0` and its own
   * `overflow-y-auto` shrinks and scrolls by itself while the rest stays put
   * (the link picker keeps its field in view this way).
   */
  ownScroll?: boolean;
  children: ReactNode;
}

/**
 * The sheet's surface: grab handle, title, close button, content. Presentational.
 * Inside a height-capped parent the handle, title and close button stay put and
 * only the content scrolls; inline (story page) it takes its natural height.
 */
export function SheetPanel({
  title,
  titleId,
  eyebrow,
  large = false,
  onClose,
  action,
  adaptive = false,
  ownScroll = false,
  layout,
  subtitle,
  subtitleId,
  children,
}: SheetPanelProps) {
  /** Where the current touch or pen press started, for swipe-down-to-close. */
  const swipeFrom = useRef<{ x: number; y: number } | null>(null);
  if (layout === 'confirm') {
    return (
      <div className="flex max-h-full min-h-0 flex-col rounded-lg bg-raised text-ink shadow-sheet">
        <div data-sheet-content className="min-h-0 overflow-y-auto p-5">
          <h2 id={titleId} className="type-title-sm m-0 mb-2 break-words">
            {title}
          </h2>
          {children}
        </div>
      </div>
    );
  }
  if (layout === 'actions') {
    return (
      <div className="flex max-h-full min-h-0 flex-col rounded-t-lg bg-raised text-ink shadow-sheet">
        <div
          data-sheet-swipe
          className="shrink-0 touch-none"
          onPointerDown={(e) => {
            swipeFrom.current = e.pointerType === 'mouse' ? null : { x: e.clientX, y: e.clientY };
          }}
          onPointerCancel={() => {
            swipeFrom.current = null;
          }}
          onPointerUp={(e) => {
            const from = swipeFrom.current;
            swipeFrom.current = null;
            if (!from) return;
            const down = e.clientY - from.y;
            if (down > SWIPE_CLOSE_PX && down > Math.abs(e.clientX - from.x)) onClose?.();
          }}
        >
          <div data-grab-handle className="flex justify-center pt-2" aria-hidden="true">
            <span className="h-1 w-9 rounded-full bg-border" />
          </div>
          {/* Takes the dialog's first focus, so no row opens with a focus ring. */}
          <div
            data-autofocus
            tabIndex={-1}
            className="mx-4 border-0 border-b border-solid border-border pt-2 pb-3 outline-hidden"
          >
            <h2 id={titleId} className="type-title-sm m-0 break-words">
              {title}
            </h2>
            {subtitle && (
              <p
                id={subtitleId}
                data-sheet-subtitle
                className="type-ui fs-13 m-0 mt-0.5 text-muted"
              >
                {subtitle}
              </p>
            )}
          </div>
        </div>
        <div
          data-sheet-content
          className="min-h-0 overflow-y-auto px-4 pt-1 pb-[max(8px,env(safe-area-inset-bottom))]"
        >
          {children}
        </div>
      </div>
    );
  }
  return (
    <div
      className={`flex max-h-full min-h-0 flex-col rounded-t-lg bg-raised text-ink shadow-sheet ${
        adaptive ? 'md:rounded-lg md:pt-2' : ''
      }`}
    >
      <div
        data-grab-handle
        className={`flex shrink-0 justify-center pt-2 ${adaptive ? 'md:hidden' : ''}`}
        aria-hidden="true"
      >
        <span className="h-1 w-9 rounded-full bg-border" />
      </div>
      <div className="flex shrink-0 items-center justify-between gap-3 px-4 pt-1">
        <div className="min-w-0">
          {eyebrow && (
            <p data-sheet-eyebrow className="type-label m-0 mt-2 mb-1 text-muted uppercase">
              {eyebrow}
            </p>
          )}
          <h2 id={titleId} className={`type-title-sm m-0 ${large ? 'fs-24' : ''}`}>
            {title}
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {action}
          {onClose && (
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="-mr-2 flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-muted hover:bg-sunken"
            >
              <Icon name="close" size={20} />
            </button>
          )}
        </div>
      </div>
      <div
        data-sheet-content
        className={`min-h-0 overflow-y-auto px-4 pt-2 pb-[max(16px,env(safe-area-inset-bottom))] ${
          ownScroll ? 'flex flex-col' : ''
        }`}
      >
        {children}
      </div>
    </div>
  );
}

/** Where a wide-screen popover sits: the cursor's line box, in viewport pixels. */
export interface SheetAnchor {
  left: number;
  top: number;
  bottom: number;
}

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** See `SheetPanel`. */
  eyebrow?: string;
  /** See `SheetPanel`. */
  large?: boolean;
  /** See `SheetPanel`. */
  action?: ReactNode;
  /**
   * From the `md` breakpoint (768px) up, a dialog instead of a bottom sheet:
   * a popover at `anchor` when one is given, else centred near the top. Below
   * it, the bottom sheet with its grab handle, as always.
   */
  adaptive?: boolean;
  anchor?: SheetAnchor | null;
  /**
   * Height of an on-screen keyboard covering the bottom of the layout
   * viewport (from `visualViewport`): the bottom sheet sits on top of it.
   */
  keyboardInset?: number;
  /** See `SheetPanel`: a child scrolls by itself. */
  ownScroll?: boolean;
  /** The id of the element inside that describes the dialog (a decision's consequence), read after its title. */
  describedBy?: string;
  /** See `SheetPanel`. */
  layout?: 'actions' | 'confirm';
  /** See `SheetPanel`. */
  subtitle?: string;
  children: ReactNode;
}

/** How far down a press on the header must travel to close an `actions` sheet, in px. */
const SWIPE_CLOSE_PX = 48;

/** Popover width and the margin kept from the viewport edges, in px (md and up). */
const POPOVER_WIDTH = 448;
const EDGE = 16;
/** The popover's tallest height, and the room below the cursor that keeps it there. */
const POPOVER_MAX = 560;
const POPOVER_MIN_ROOM = 360;

/**
 * CSS variables placing the popover under the anchor (`--pop-top`), or above it
 * (`--pop-bottom`) when there is more room there, inside the viewport. It
 * takes at most that side's room: in a short window it is short and its
 * content scrolls (spec: a popover anchored to the cursor, whatever the height).
 */
export function popoverPlacement(
  anchor: SheetAnchor,
  vw: number = window.innerWidth,
  vh: number = window.innerHeight,
): Record<string, string> {
  const left = Math.max(EDGE, Math.min(anchor.left, vw - POPOVER_WIDTH - EDGE));
  const below = vh - anchor.bottom - 8 - EDGE;
  const above = anchor.top - 8 - EDGE;
  if (below >= POPOVER_MIN_ROOM || below >= above) {
    const top = anchor.bottom + 8;
    return {
      '--pop-left': `${left}px`,
      '--pop-top': `${top}px`,
      '--pop-max': `${Math.max(0, Math.min(POPOVER_MAX, below))}px`,
    };
  }
  const height = Math.max(0, Math.min(POPOVER_MAX, above));
  return {
    '--pop-left': `${left}px`,
    // Its bottom edge just above the cursor's line, however tall the content is.
    '--pop-bottom': `${vh - (anchor.top - 8)}px`,
    '--pop-max': `${height}px`,
  };
}

const SHEET_CLASSES =
  'inset-x-0 top-auto bottom-[var(--kb,0px)] mx-auto my-0 max-h-[calc(100dvh-env(safe-area-inset-top)-24px-var(--kb,0px))] w-auto max-w-xl flex-col overflow-visible border-0 bg-transparent py-0 pr-safe pl-safe text-ink open:flex backdrop:bg-ink/40 motion-safe:animate-[sheet-in_240ms_cubic-bezier(0.2,0.8,0.2,1)] motion-safe:backdrop:animate-[fade-in_200ms_ease-out]';
/** `layout="confirm"`: a small dialog in the middle of the screen. */
const CONFIRM_CLASSES =
  'inset-0 m-auto h-fit max-h-[calc(100dvh-32px)] w-[min(20rem,calc(100vw-32px))] flex-col overflow-visible border-0 bg-transparent p-0 text-ink open:flex backdrop:bg-ink/40 motion-safe:animate-[fade-in_120ms_ease-out] motion-safe:backdrop:animate-[fade-in_200ms_ease-out]';
/** md and up, no anchor: a dialog near the top, centred. */
const DIALOG_CLASSES =
  'md:top-[12vh] md:bottom-auto md:max-h-[76vh] md:w-[28rem] md:px-0 md:motion-safe:animate-[fade-in_120ms_ease-out]';
/** md and up, anchored: a popover at the cursor, page left visible. */
const POPOVER_CLASSES =
  'md:top-(--pop-top,auto) md:right-auto md:bottom-(--pop-bottom,auto) md:left-(--pop-left) md:mx-0 md:max-h-(--pop-max) md:w-[28rem] md:px-0 md:backdrop:bg-ink/10 md:motion-safe:animate-[fade-in_120ms_ease-out]';

/**
 * A modal bottom sheet (link picker, missing link, MOC chooser) on the native
 * modal `<dialog>`: `showModal()` makes the rest of the page inert and keeps
 * focus inside, so there is no hand-written Tab trap. Slides up unless the OS
 * asks for reduced motion (`motion-safe:` only); closes on Escape (the
 * dialog's `cancel` event, mapped to `onClose` so React state stays the source
 * of truth), a click on the backdrop or the close button; focuses the first
 * control (or the one marked `data-autofocus`) and returns focus to where it was.
 */
export function Sheet({
  open,
  onClose,
  title,
  eyebrow,
  large = false,
  action,
  adaptive = false,
  anchor = null,
  keyboardInset = 0,
  ownScroll = false,
  describedBy,
  layout,
  subtitle,
  children,
}: SheetProps) {
  const titleId = useId();
  const subtitleId = useId();
  const description = describedBy ?? (subtitle ? subtitleId : undefined);
  const dialog = useRef<HTMLDialogElement>(null);
  /** Whether the current press went down and came up on the backdrop (the dialog itself). */
  const pressedBackdrop = useRef(false);
  const releasedBackdrop = useRef(false);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const node = dialog.current;
    if (!open || !node) return;
    const previous = document.activeElement as HTMLElement | null;
    if (!node.open) node.showModal();
    // showModal focuses the first focusable control; a control marked
    // `data-autofocus` (the link picker's field) takes it instead. The rest
    // covers engines that do not focus (and keeps focus inside when there is none).
    const preferred = node.querySelector<HTMLElement>('[data-autofocus]');
    if (preferred) preferred.focus();
    else if (!node.contains(document.activeElement)) {
      (node.querySelector<HTMLElement>('button, [href], input, select, textarea') ?? node).focus();
    }
    const onCancel = (e: Event) => {
      e.preventDefault();
      onCloseRef.current();
    };
    node.addEventListener('cancel', onCancel);
    return () => {
      node.removeEventListener('cancel', onCancel);
      if (node.open) node.close();
      previous?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  const placement = adaptive && anchor ? popoverPlacement(anchor) : null;
  return createPortal(
    // A click whose target is the dialog itself landed on the backdrop: the
    // panel fills the dialog box, so everything inside targets the panel. A
    // press that starts or ends on the panel (a drag, a text selection) also
    // clicks the dialog, their common ancestor, so the press must go down and
    // come up on the dialog too.
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      {...(description ? { 'aria-describedby': description } : {})}
      onPointerDown={(e) => {
        pressedBackdrop.current = e.target === e.currentTarget;
        releasedBackdrop.current = false;
      }}
      onPointerUp={(e) => {
        // A touch keeps its pointerdown target (implicit pointer capture), so
        // ask where the pointer physically ended; the backdrop hit-tests as
        // the dialog itself.
        const ended =
          (typeof document.elementFromPoint === 'function'
            ? document.elementFromPoint(e.clientX, e.clientY)
            : null) ?? e.target;
        releasedBackdrop.current = ended === e.currentTarget;
      }}
      onClick={(e) => {
        const onBackdrop = pressedBackdrop.current && releasedBackdrop.current;
        pressedBackdrop.current = false;
        releasedBackdrop.current = false;
        if (onBackdrop && e.target === e.currentTarget) onClose();
      }}
      data-presentation={
        layout === 'confirm' ? 'dialog' : adaptive ? (placement ? 'popover' : 'dialog') : 'sheet'
      }
      style={
        {
          ...placement,
          ...(keyboardInset > 0 ? { '--kb': `${keyboardInset}px` } : {}),
        } as CSSProperties
      }
      className={
        layout === 'confirm'
          ? CONFIRM_CLASSES
          : `${SHEET_CLASSES} ${adaptive ? (placement ? POPOVER_CLASSES : DIALOG_CLASSES) : ''}`
      }
    >
      <SheetPanel
        title={title}
        titleId={titleId}
        eyebrow={eyebrow}
        large={large}
        onClose={onClose}
        action={action}
        adaptive={adaptive}
        ownScroll={ownScroll}
        layout={layout}
        subtitle={subtitle}
        subtitleId={subtitleId}
      >
        {children}
      </SheetPanel>
    </dialog>,
    document.body,
  );
}
