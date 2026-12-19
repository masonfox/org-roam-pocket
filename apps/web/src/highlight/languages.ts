/**
 * The highlighting allow-list (theme-families D8, read-view spec "Source
 * blocks are highlighted"). Each org language name maps to a loader that
 * `import()`s one `@codemirror/legacy-modes` stream parser; the parser lives
 * in its own lazy chunk, so the entry chunk holds only this table. Adding a
 * language is one line here plus a budget check (see the PR's size table).
 *
 * Dropped to fit the 30 KB gz budget (task 3.1): SQL (10.9 KB gz alone).
 */
import type { StreamParser } from '@codemirror/language';

export type Parser = StreamParser<unknown>;
export type Loader = () => Promise<Parser>;

// Loaders are named so aliases share one module (one chunk, one cache entry).
const lisp: Loader = () =>
  import('@codemirror/legacy-modes/mode/commonlisp').then((m) => m.commonLisp);
const scheme: Loader = () => import('@codemirror/legacy-modes/mode/scheme').then((m) => m.scheme);
const clojure: Loader = () =>
  import('@codemirror/legacy-modes/mode/clojure').then((m) => m.clojure);
const shell: Loader = () => import('@codemirror/legacy-modes/mode/shell').then((m) => m.shell);
const python: Loader = () => import('@codemirror/legacy-modes/mode/python').then((m) => m.python);
const javascript: Loader = () =>
  import('@codemirror/legacy-modes/mode/javascript').then((m) => m.javascript);
const typescript: Loader = () =>
  import('@codemirror/legacy-modes/mode/javascript').then((m) => m.typescript);
const json: Loader = () => import('@codemirror/legacy-modes/mode/javascript').then((m) => m.json);
const yaml: Loader = () => import('@codemirror/legacy-modes/mode/yaml').then((m) => m.yaml);
const css: Loader = () => import('@codemirror/legacy-modes/mode/css').then((m) => m.css);
const html: Loader = () => import('@codemirror/legacy-modes/mode/xml').then((m) => m.html);
const xml: Loader = () => import('@codemirror/legacy-modes/mode/xml').then((m) => m.xml);

/** Org language name (lower case) to loader. */
export const ALLOW_LIST: Readonly<Record<string, Loader>> = {
  'emacs-lisp': lisp,
  elisp: lisp,
  lisp,
  scheme,
  clojure,
  sh: shell,
  bash: shell,
  zsh: shell,
  shell,
  python,
  js: javascript,
  javascript,
  ts: typescript,
  typescript,
  json,
  yaml,
  yml: yaml,
  css,
  html,
  xml,
};

/** A block over either limit is never highlighted (spec: 200 lines or 20 KB). */
export const MAX_LINES = 200;
export const MAX_BYTES = 20 * 1024;

/** The loader for an org language name, or null when it is not allow-listed. */
export function loaderFor(lang: string | undefined): Loader | null {
  const key = (lang ?? '').trim().toLowerCase();
  return (Object.hasOwn(ALLOW_LIST, key) ? ALLOW_LIST[key] : undefined) ?? null;
}

/** True when `code` is within the size cap (200 lines, 20 KB of UTF-8). */
export function withinCap(code: string): boolean {
  if (code.length > MAX_BYTES) return false;
  let lines = 1;
  for (let i = 0; i < code.length; i++) if (code.charCodeAt(i) === 10) lines++;
  return lines <= MAX_LINES && new TextEncoder().encode(code).length <= MAX_BYTES;
}
