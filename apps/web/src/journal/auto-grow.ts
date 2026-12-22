/**
 * A textarea as tall as its text, never taller for having the focus. CSS does
 * it where it can (`field-sizing: content`, the `.auto-grow` class in app.css,
 * iOS 26.2 and newer); elsewhere the height is written from `scrollHeight`.
 * `min-height` and `max-height` bound it either way.
 */
import { useLayoutEffect, type RefObject } from 'react';

const native = () =>
  typeof CSS !== 'undefined' && !!CSS.supports && CSS.supports('field-sizing', 'content');

function fit(el: HTMLTextAreaElement): void {
  el.style.height = 'auto';
  // scrollHeight leaves out the border; the box is border-box.
  el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
}

export function useAutoGrow(ref: RefObject<HTMLTextAreaElement | null>, value: string): void {
  // Every render: the field can be a new element (a composer opened) with the same text.
  useLayoutEffect(() => {
    if (!native() && ref.current) fit(ref.current);
  });
  // Wrapping changes with the width (rotation), not only with the text.
  useLayoutEffect(() => {
    if (native()) return;
    const onResize = () => {
      if (ref.current) fit(ref.current);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [ref, value]);
}
