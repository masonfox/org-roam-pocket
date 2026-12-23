import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Icon } from './icons';

export interface MenuAction {
  label: string;
  onSelect: () => void;
  /** Shown but not actionable; the menu's `note` (or this item's own `why`) says why. */
  disabled?: boolean;
  /** This item's own reason when disabled, shown under the items; else the menu's `note`. */
  why?: string;
  /** Text in the danger colour (an action that removes something). */
  destructive?: boolean;
}

interface OverflowMenuProps {
  /** The button's accessible name, e.g. "More actions". */
  label: string;
  items: readonly MenuAction[];
  /** A short sentence under the items, e.g. why one is disabled; disabled items point at it (unless they carry their own `why`). */
  note?: string | null;
  /**
   * Replaces the button's own pill-hover look with this class list instead
   * (section-actions' desktop `⋯`, one of a heading row's `RowAction`s and
   * styled to match: ghost, 44 by 44 px, no pill). Every other caller (the
   * note header's own `⋯`, not one of a row) keeps the usual look.
   */
  triggerClassName?: string;
  /**
   * Told every time the menu's own open state changes (section-actions): a
   * caller that freezes `items` while open (so a background refetch cannot
   * swap a choice's closure out from under a still-open menu) needs to know
   * when "open" starts and ends; this component owns that state, so it is
   * the only one that can say.
   */
  onOpenChange?: (open: boolean) => void;
}

/**
 * A "…" button that opens a menu of actions (the note header's overflow, C28),
 * following the ARIA menu button pattern: the button has aria-haspopup and
 * aria-expanded; Enter, Space or a click opens the menu with focus on its first
 * item (ArrowUp on the button: its last). In the menu, ArrowDown and ArrowUp
 * move (wrapping), Home and End jump; Escape closes it and returns focus to the
 * button; Tab closes it and moves on; a press outside closes it. Choosing an
 * item closes the menu, returns focus to the button, then runs the action (a
 * sheet it opens takes focus from there and returns it to the button). A
 * disabled item stays focusable and is marked aria-disabled.
 */
export function OverflowMenu({
  label,
  items,
  note = null,
  triggerClassName,
  onOpenChange,
}: OverflowMenuProps) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    onOpenChange?.(open);
    // Told on every change, not a dependency itself: `onOpenChange` is
    // usually a fresh closure each render, and this must fire once per
    // actual open/close, never on every re-render while open stays open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  /** The item to focus once the menu is open: first, last, or none (a press elsewhere closed it). */
  const [focusAt, setFocusAt] = useState<'first' | 'last'>('first');
  const id = useId();
  const buttonId = `${id}-button`;
  const menuId = `${id}-menu`;
  const noteId = `${id}-note`;
  /** The sentences under the items: the menu's note and each disabled item's own reason, once each. */
  const reasonOf = (item: MenuAction) => (item.disabled ? (item.why ?? note) : null);
  const reasons = [
    ...new Set(items.map(reasonOf).filter((r): r is string => typeof r === 'string' && r !== '')),
  ];
  const reasonId = (text: string) => `${noteId}-${reasons.indexOf(text)}`;
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLUListElement>(null);

  const itemEls = () => [
    ...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []),
  ];

  // Focus moves into the menu as it opens.
  useEffect(() => {
    if (!open) return;
    const els = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    (focusAt === 'last' ? els.at(-1) : els[0])?.focus();
  }, [open, focusAt]);

  // A press outside the menu and its button closes it (focus stays where the press put it).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };

  const openAt = (at: 'first' | 'last') => {
    setFocusAt(at);
    setOpen(true);
  };

  const onButtonKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      openAt(e.key === 'ArrowUp' ? 'last' : 'first');
    }
  };

  const onMenuKey = (e: KeyboardEvent<HTMLUListElement>) => {
    const els = itemEls();
    const at = els.indexOf(document.activeElement as HTMLElement);
    const move = (to: number) => {
      e.preventDefault();
      els[(to + els.length) % els.length]?.focus();
    };
    switch (e.key) {
      case 'ArrowDown':
        move(at + 1);
        break;
      case 'ArrowUp':
        move(at - 1);
        break;
      case 'Home':
        move(0);
        break;
      case 'End':
        move(els.length - 1);
        break;
      case 'Escape':
        e.preventDefault();
        // The menu's own Escape: a sheet or dialog behind it stays open.
        e.stopPropagation();
        close(true);
        break;
      case 'Tab':
        // Focus moves on from the button's place; the menu closes behind it.
        button.current?.focus();
        setOpen(false);
        break;
    }
  };

  const choose = (item: MenuAction) => {
    if (item.disabled) return;
    close(true);
    item.onSelect();
  };

  if (items.length === 0) return null;
  return (
    <div ref={box} className="relative">
      <button
        ref={button}
        id={buttonId}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        data-overflow-button
        {...(triggerClassName ? { 'data-row-action': '', 'data-icon-button': '' } : {})}
        onClick={() => (open ? close(false) : openAt('first'))}
        onKeyDown={onButtonKey}
        className={
          triggerClassName ??
          'flex size-11 cursor-pointer items-center justify-center rounded-pill border-0 bg-transparent text-muted hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
        }
      >
        <Icon name="ellipsis" size={22} />
      </button>
      {open && (
        <div
          data-overflow-menu
          className="absolute top-full right-0 z-30 mt-1 w-max max-w-80 min-w-56 rounded-md border border-solid border-border bg-raised py-1 text-ink shadow-sheet"
        >
          <ul
            ref={menu}
            id={menuId}
            role="menu"
            aria-labelledby={buttonId}
            onKeyDown={onMenuKey}
            className="m-0 list-none p-0"
          >
            {items.map((item) => (
              <li key={item.label} role="none">
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  aria-disabled={item.disabled ? true : undefined}
                  aria-describedby={reasonOf(item) ? reasonId(reasonOf(item) as string) : undefined}
                  onClick={() => choose(item)}
                  className={`flex min-h-11 w-full cursor-pointer items-center border-0 bg-transparent px-4 text-left type-ui hover:bg-sunken focus:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                    item.disabled
                      ? 'cursor-default text-muted'
                      : item.destructive
                        ? 'text-status-error'
                        : 'text-ink'
                  }`}
                  {...(item.destructive ? { 'data-destructive': '' } : {})}
                >
                  {item.label}
                </button>
              </li>
            ))}
          </ul>
          {reasons.map((text, n) => (
            <p
              key={text}
              id={`${noteId}-${n}`}
              className={`type-ui m-0 px-4 pt-1 text-muted ${n === reasons.length - 1 ? 'pb-2' : ''}`}
            >
              {text}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
