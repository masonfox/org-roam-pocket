/**
 * `highlight(code, lang)`: the read view's entry to syntax highlighting. The
 * only code in the entry chunk besides the allow-list; the tokenizer and each
 * language are lazy chunks. Resolves to null whenever the block should stay
 * plain ink: unknown, empty or `text`/`example` language, a block over the
 * size cap, or any failure (loader or parser).
 */
import type { Run } from './engine.ts';
import { loaderFor, withinCap } from './languages.ts';

export type { Run, SynToken } from './engine.ts';

export async function highlight(code: string, lang: string | undefined): Promise<Run[] | null> {
  const load = loaderFor(lang);
  if (!load || !code || !withinCap(code)) return null;
  try {
    const [parser, engine] = await Promise.all([load(), import('./engine.ts')]);
    return engine.tokenize(parser, code);
  } catch {
    return null;
  }
}

/** The Tailwind classes for a run (`text-syn-*`; comments are italic). */
export function runClass(token: Run['token']): string | undefined {
  switch (token) {
    case 'keyword':
      return 'text-syn-keyword';
    case 'string':
      return 'text-syn-string';
    case 'function':
      return 'text-syn-function';
    case 'number':
      return 'text-syn-number';
    case 'type':
      return 'text-syn-type';
    case 'comment':
      return 'text-syn-comment italic';
    default:
      return undefined;
  }
}
