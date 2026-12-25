/** @vitest-environment jsdom */
/**
 * `liftOntoBar`'s `restsOnTabBar` (Quick Add's composer, journal-today
 * "pinned just above the tab bar"): with no real on-screen keyboard it rests
 * above the shell's tab bar; once `keyboardUp()` says a real keyboard is up
 * (the visual viewport is `KEYBOARD_THRESHOLD`px or more shorter), it drops
 * to just the accessory bar's own height, same as without `restsOnTabBar`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ACCESSORY_BAR_HEIGHT, KEYBOARD_THRESHOLD } from '../editor/keyboard';
import { liftOntoBar } from './dock-lift';

/** A controllable `window.visualViewport` (jsdom has none). */
class FakeVisualViewport extends EventTarget {
  height = 800;
  offsetTop = 0;
  set(height: number) {
    this.height = height;
    this.dispatchEvent(new Event('resize'));
  }
}

let vv: FakeVisualViewport;
let el: HTMLElement;
let undo: (() => void) | undefined;

beforeEach(() => {
  vv = new FakeVisualViewport();
  Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  el = document.createElement('div');
  el.style.position = 'fixed';
  document.body.appendChild(el);
});

afterEach(() => {
  undo?.();
  undo = undefined;
  el.remove();
});

const REST_ON_TAB_BAR = `calc(var(--tabbar-height) + env(safe-area-inset-bottom) + ${ACCESSORY_BAR_HEIGHT}px)`;
const REST_ON_BAR_ONLY = `${ACCESSORY_BAR_HEIGHT}px`;

describe('dock-lift: restsOnTabBar vs the keyboard being up or down', () => {
  it('rests above the tab bar while no real keyboard is up', () => {
    undo = liftOntoBar(el, true);
    expect(el.style.bottom).toBe(REST_ON_TAB_BAR);
  });

  it('drops to just the bar height once the viewport is exactly the threshold shorter (keyboard up)', () => {
    undo = liftOntoBar(el, true);
    vv.set(800 - KEYBOARD_THRESHOLD);
    expect(el.style.bottom).toBe(REST_ON_BAR_ONLY);
  });

  it('stays resting on the tab bar one px short of the threshold (keyboard still down)', () => {
    undo = liftOntoBar(el, true);
    vv.set(800 - KEYBOARD_THRESHOLD + 1);
    expect(el.style.bottom).toBe(REST_ON_TAB_BAR);
  });

  it('returns to resting on the tab bar once the keyboard closes again', () => {
    undo = liftOntoBar(el, true);
    vv.set(800 - KEYBOARD_THRESHOLD);
    expect(el.style.bottom).toBe(REST_ON_BAR_ONLY);
    vv.set(800);
    expect(el.style.bottom).toBe(REST_ON_TAB_BAR);
  });

  it('without restsOnTabBar, the dock always sits at just the bar height, keyboard or not', () => {
    undo = liftOntoBar(el, false);
    expect(el.style.bottom).toBe(REST_ON_BAR_ONLY);
    vv.set(800 - KEYBOARD_THRESHOLD);
    expect(el.style.bottom).toBe(REST_ON_BAR_ONLY);
    vv.set(800);
    expect(el.style.bottom).toBe(REST_ON_BAR_ONLY);
  });

  it('does nothing to an element that is not position: fixed', () => {
    el.style.position = 'static';
    undo = liftOntoBar(el, true);
    expect(el.style.bottom).toBe('');
    expect(el.style.transform).toBe('');
  });

  it('follows the keyboard by a transform, and the undo puts the dock back', () => {
    vv.set(464);
    const stop = liftOntoBar(el);
    expect(el.style.bottom).toBe(REST_ON_BAR_ONLY);
    expect(el.style.transform).toBe('translate3d(0px, -336px, 0px)');
    stop();
    expect(el.style.bottom).toBe('');
    expect(el.style.transform).toBe('');
  });

  it('lets go of a dock that a rotation turns into one in the page, and lifts it again after', () => {
    vv.set(464);
    undo = liftOntoBar(el);
    // Landscape on an iPad: the dock is in the page now.
    el.style.position = 'static';
    window.dispatchEvent(new Event('resize'));
    expect(el.style.bottom).toBe('');
    expect(el.style.transform).toBe('');
    el.style.position = 'fixed';
    window.dispatchEvent(new Event('resize'));
    expect(el.style.bottom).toBe(REST_ON_BAR_ONLY);
    expect(el.style.transform).toBe('translate3d(0px, -336px, 0px)');
  });
});
