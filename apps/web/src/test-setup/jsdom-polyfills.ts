/**
 * jsdom (unlike real browsers) has no layout engine, so `Range` and
 * `Element` never implement `getClientRects`/`getBoundingClientRect` at
 * all — calling them throws `TypeError: ... is not a function`, not an
 * empty result. CodeMirror measures on a `requestAnimationFrame` after a
 * jsdom test's component tree has already unmounted (teardown runs before
 * that frame fires in CI, flaking `NoteScreen.sessionPreview.test.tsx` and
 * friends with this exact uncaught TypeError.
 *
 * Polyfills both with an empty-but-callable stand-in: enough for code that
 * merely calls the method and iterates/measures an (empty) result, never
 * for assertions on real layout — jsdom has none to offer either way.
 *
 * Guarded on `Range`/`Element` existing, so vitest's `node` environment
 * tests (no DOM at all) import this setup file as a no-op.
 */
const EMPTY_RECT: DOMRect = {
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  toJSON: () => ({}),
};

function polyfill(proto: { getClientRects?: () => DOMRectList }): void {
  if (typeof proto.getClientRects === 'function') return;
  const emptyList = Object.assign([], {
    item: () => null,
    [Symbol.iterator]: Array.prototype[Symbol.iterator],
  }) as unknown as DOMRectList;
  proto.getClientRects = () => emptyList;
  (proto as { getBoundingClientRect?: () => DOMRect }).getBoundingClientRect = () => EMPTY_RECT;
}

if (typeof Range !== 'undefined') polyfill(Range.prototype);
if (typeof Element !== 'undefined') polyfill(Element.prototype);
