/**
 * Public-repo hygiene check (ci-pipeline spec, "Hygiene check"; task 1.4).
 *
 * Fails when the tree contains:
 *   - an `.org` file outside `fixtures/`
 *   - an index file: `*.db`, `*.db-journal` or `.orgids` (anywhere)
 *   - a UUID-shaped string (8-4-4-4-12 hex) in the content or repository-relative
 *     path (directory components included) of a file outside `fixtures/`
 *   - a private key header (PEM armor line `-----BEGIN ... PRIVATE KEY-----`, anywhere)
 *
 * Findings name the rule, file and line only, never the matched text, so a real
 * ID or key that slipped in is not copied into public CI logs. Paths in findings
 * have UUID-shaped substrings redacted and control characters escaped.
 *
 * In CI (`GITHUB_ACTIONS` or `CI` set) every finding for a file that matches
 * the path rules `org-outside-fixtures` or `index-file` prints a placeholder and
 * the file extension instead of the path (rule and line are kept), since a
 * stray note's file name can carry a private title. Locally the full (redacted)
 * path is printed so the file can be found.
 *
 * CLI: `npm run hygiene` checks the git tree (tracked plus untracked, non-ignored files).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { GENERATED_FILES, INPUT_FILES, generateThemes } from './gen-themes.mjs';

export type Rule =
  'org-outside-fixtures' | 'index-file' | 'uuid-outside-fixtures' | 'private-key' | 'theme-drift';

export interface Finding {
  rule: Rule;
  path: string;
  /** 1-based line for content rules; absent for path rules. */
  line?: number;
  message: string;
}

export interface TreeEntry {
  /** Repository-relative path with `/` separators. */
  path: string;
  content: string | Uint8Array;
}

const UUID_RE =
  /(?<![0-9A-Fa-f])[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}(?![0-9A-Fa-f])/;
const UUID_RE_GLOBAL = new RegExp(UUID_RE.source, 'g');
const PRIVATE_KEY_RE = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/;

export function isUnderFixtures(path: string): boolean {
  return path.startsWith('fixtures/');
}

function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function toText(content: string | Uint8Array): string | null {
  if (typeof content === 'string') return content;
  // UTF-16 text with a BOM is full of NUL bytes: decode it before the binary heuristic.
  if (content[0] === 0xff && content[1] === 0xfe)
    return new TextDecoder('utf-16le').decode(content);
  if (content[0] === 0xfe && content[1] === 0xff)
    return new TextDecoder('utf-16be').decode(content);
  if (content.includes(0)) return null; // binary: no text rules apply
  return new TextDecoder('utf-8').decode(content);
}

export function checkPath(path: string): Finding[] {
  const out: Finding[] = [];
  const name = basename(path).toLowerCase();
  if (name.endsWith('.org') && !isUnderFixtures(path)) {
    out.push({ rule: 'org-outside-fixtures', path, message: '.org file outside fixtures/' });
  }
  if (name.endsWith('.db') || name.endsWith('.db-journal') || name === '.orgids') {
    out.push({ rule: 'index-file', path, message: 'index or database file' });
  }
  if (!isUnderFixtures(path) && UUID_RE.test(path)) {
    out.push({
      rule: 'uuid-outside-fixtures',
      path,
      message: 'UUID-shaped string in path outside fixtures/',
    });
  }
  return out;
}

export function checkContent(path: string, content: string | Uint8Array): Finding[] {
  const text = toText(content);
  if (text === null) return [];
  const out: Finding[] = [];
  const fixture = isUnderFixtures(path);
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    if (!fixture && UUID_RE.test(line)) {
      out.push({
        rule: 'uuid-outside-fixtures',
        path,
        line: i + 1,
        message: 'UUID-shaped string outside fixtures/',
      });
    }
    if (PRIVATE_KEY_RE.test(line)) {
      out.push({ rule: 'private-key', path, line: i + 1, message: 'private key header' });
    }
  });
  return out;
}

export function checkTree(entries: Iterable<TreeEntry>): Finding[] {
  const out: Finding[] = [];
  for (const { path, content } of entries) {
    out.push(...checkPath(path), ...checkContent(path, content));
  }
  return out;
}

/** A path safe for public logs: UUID-shaped substrings redacted, control characters escaped. */
export function redactPath(path: string): string {
  return path.replace(UUID_RE_GLOBAL, '<uuid>').replace(
    // eslint-disable-next-line no-control-regex -- matching control characters is the point
    /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

/** Path rules that make a file's name private: withheld in CI for every finding of that file. */
const PATH_WITHHELD_RULES: ReadonlySet<Rule> = new Set(['org-outside-fixtures', 'index-file']);

/** True in CI (`GITHUB_ACTIONS` or `CI` set), where output is public. */
export function isCi(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.GITHUB_ACTIONS || env.CI);
}

/** The extension a path rule matched (`.org`, `.db`, `.db-journal`, `.orgids`). */
function fileExtension(path: string): string {
  const name = basename(path).toLowerCase();
  if (name.endsWith('.db-journal')) return '.db-journal';
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot);
}

/** True when `path` itself matches a path rule whose file name is withheld in CI. */
function isWithheldPath(path: string): boolean {
  return checkPath(path).some((f) => PATH_WITHHELD_RULES.has(f.rule));
}

/** One finding as a log line; `ci` withholds the path of any file matching a withheld path rule. */
export function formatFinding(f: Finding, ci: boolean = isCi()): string {
  const where =
    ci && isWithheldPath(f.path)
      ? `<path withheld> (${redactPath(fileExtension(f.path))})`
      : redactPath(f.path);
  return `hygiene: ${f.rule}: ${where}${f.line === undefined ? '' : `:${f.line}`}: ${f.message}`;
}

/** Tracked plus untracked (non-ignored) files of the git tree at `cwd`. */
export function listGitFiles(cwd: string): string[] {
  const out = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    {
      cwd,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  return [...new Set(out.split('\0').filter(Boolean))].sort();
}

function* readEntries(cwd: string, paths: string[]): Generator<TreeEntry> {
  for (const path of paths) {
    try {
      yield { path, content: readFileSync(`${cwd}/${path}`) };
    } catch (err) {
      // Deleted in the working tree but still in the index: only path rules apply.
      if (
        (err as NodeJS.ErrnoException).code === 'ENOENT' ||
        (err as NodeJS.ErrnoException).code === 'EISDIR'
      ) {
        yield { path, content: '' };
      } else {
        throw err;
      }
    }
  }
}

/**
 * Theme drift (theming spec, "Generated files are not hand-edited"): regenerates
 * the two theme files in memory from palettes.json and tokens.css and reports
 * each committed file that differs, or is missing. `read` returns a file's text
 * by repository-relative path, or null when it does not exist.
 */
export function checkThemeDrift(read: (path: string) => string | null): Finding[] {
  const palettes = read(INPUT_FILES.palettes);
  const tokensCss = read(INPUT_FILES.tokens);
  if (palettes === null || tokensCss === null) return [];
  let fresh: { css: string; ts: string };
  try {
    fresh = generateThemes({ palettes, tokensCss });
  } catch (err) {
    return [
      {
        rule: 'theme-drift',
        path: INPUT_FILES.palettes,
        message: `the theme generator rejects its inputs: ${(err as Error).message}`,
      },
    ];
  }
  const out: Finding[] = [];
  for (const kind of ['css', 'ts'] as const) {
    const path = GENERATED_FILES[kind];
    if (read(path) !== fresh[kind]) {
      out.push({
        rule: 'theme-drift',
        path,
        message: 'differs from a fresh generation: run `npm run tokens` and commit the result',
      });
    }
  }
  return out;
}

export function main(cwd = process.cwd()): number {
  const paths = listGitFiles(cwd);
  const findings = checkTree(readEntries(cwd, paths));
  findings.push(
    ...checkThemeDrift((path) => {
      try {
        return readFileSync(`${cwd}/${path}`, 'utf8');
      } catch {
        return null;
      }
    }),
  );
  const ci = isCi();
  for (const f of findings) console.error(formatFinding(f, ci));
  console.log(`hygiene: ${paths.length} files checked, ${findings.length} finding(s)`);
  return findings.length ? 1 : 0;
}

/** True when this module is the entry point, comparing real paths (symlinks, case). */
function isEntryPoint(): boolean {
  const arg = process.argv[1];
  if (!arg) return false;
  try {
    return realpathSync.native(arg) === realpathSync.native(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  process.exit(main());
}
