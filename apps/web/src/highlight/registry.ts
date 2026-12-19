/**
 * A synchronous view of the lazy language chunks, for the editor (theme-families
 * task 4.1). A CodeMirror stream parser cannot await, so the editor asks
 * `parserFor(lang)` for a parser that is already loaded and calls
 * `ensureParser(lang)` to load one; the editor re-parses when a load resolves.
 * A language that is not allow-listed, or whose chunk failed to load, never
 * yields a parser: its block stays plain ink.
 */
import { loaderFor, type Parser } from './languages.ts';

const loaded = new Map<string, Parser>();
const pending = new Map<string, Promise<boolean>>();
const failed = new Set<string>();

const keyOf = (lang: string | undefined | null): string => (lang ?? '').trim().toLowerCase();

/** The parser for an allow-listed language once its chunk has loaded, else null. */
export function parserFor(lang: string | undefined | null): Parser | null {
  return loaded.get(keyOf(lang)) ?? null;
}

/** True when `lang` is allow-listed and not known to fail (a load may still be needed). */
export function canHighlight(lang: string | undefined | null): boolean {
  const key = keyOf(lang);
  return loaderFor(key) !== null && !failed.has(key);
}

/**
 * Starts loading `lang` (once). Resolves true when this call newly made the
 * parser available, false when it was already loaded, is unknown, or failed.
 */
export function ensureParser(lang: string | undefined | null): Promise<boolean> {
  const key = keyOf(lang);
  const load = loaderFor(key);
  if (!load || loaded.has(key) || failed.has(key)) return Promise.resolve(false);
  let p = pending.get(key);
  if (!p) {
    p = load().then(
      (parser) => {
        loaded.set(key, parser);
        pending.delete(key);
        return true;
      },
      () => {
        failed.add(key);
        pending.delete(key);
        return false;
      },
    );
    pending.set(key, p);
  }
  return p;
}

/** Test seam: forget every loaded parser. */
export function resetRegistryForTests(): void {
  loaded.clear();
  pending.clear();
  failed.clear();
}
