/**
 * The side label a save carries (sync-and-conflict "Side labels"): `iPhone`,
 * `iPad` or `Browser`, from the user agent. iPadOS Safari reports a desktop
 * (Macintosh) user agent by default; a "Macintosh" with a touch screen is an iPad.
 */
export type DeviceLabel = 'iPhone' | 'iPad' | 'Browser';

export function deviceLabel(ua: string, maxTouchPoints = 0): DeviceLabel {
  if (/\biPhone\b|\biPod\b/.test(ua)) return 'iPhone';
  if (/\biPad\b/.test(ua)) return 'iPad';
  if (/\bMacintosh\b/.test(ua) && maxTouchPoints > 1) return 'iPad';
  return 'Browser';
}

/** The label of the device this page runs on. */
export function currentDevice(): DeviceLabel {
  if (typeof navigator === 'undefined') return 'Browser';
  return deviceLabel(navigator.userAgent, navigator.maxTouchPoints ?? 0);
}
