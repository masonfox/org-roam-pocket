/**
 * Public-repo hygiene check (ci-pipeline spec, "Hygiene check"; task 1.4).
 *
 * Fails when the tree contains:
 *   - an `.org` file outside `fixtures/`
 *   - an index file: `*.db`, `*.db-journal` or `.orgids` (anywhere)
 *   - a UUID-shaped string (8-4-4-4-12 hex) in a file outside `fixtures/`
 *   - a private key header (PEM armor line `-----BEGIN ... PRIVATE KEY-----`, anywhere)
 *
 * Findings name the rule, file and line only, never the matched text, so a real
 * ID or key that slipped in is not copied into public CI logs.
 *
 * CLI: `npm run hygiene` checks the git tree (tracked plus untracked, non-ignored files).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export type Rule = 'org-outside-fixtures' | 'index-file' | 'uuid-outside-fixtures' | 'private-key';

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
const PRIVATE_KEY_RE = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/;

export function isUnderFixtures(path: string): boolean {
  return path.startsWith('fixtures/');
}

function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function toText(content: string | Uint8Array): string | null {
  if (typeof content === 'string') return content;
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

export function formatFinding(f: Finding): string {
  return `hygiene: ${f.rule}: ${f.path}${f.line === undefined ? '' : `:${f.line}`}: ${f.message}`;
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

export function main(cwd = process.cwd()): number {
  const paths = listGitFiles(cwd);
  const findings = checkTree(readEntries(cwd, paths));
  for (const f of findings) console.error(formatFinding(f));
  console.log(`hygiene: ${paths.length} files checked, ${findings.length} finding(s)`);
  return findings.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main());
}
