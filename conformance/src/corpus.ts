import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  compareCodePoints,
  isIndexableDirName,
  isIndexableFileName,
  type SourceFile,
} from '@org-roam-pocket/org';

// Keep a BOM as text, like Python's utf-8 codec; invalid bytes become U+FFFD.
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

/**
 * Read every indexable `.org` file under `root` in the indexer's walk order:
 * a directory's files (sorted), then its subdirectories (sorted). Hidden
 * directories and files are skipped; symlinked directories are not followed.
 */
export function readCorpus(root: string): SourceFile[] {
  const out: SourceFile[] = [];
  const walk = (dir: string, rel: string) => {
    const entries = readdirSync(dir, { withFileTypes: true });
    const files = entries
      .filter((e) => !e.isDirectory() && isIndexableFileName(e.name))
      .map((e) => e.name);
    const dirs = entries
      .filter((e) => e.isDirectory() && isIndexableDirName(e.name))
      .map((e) => e.name);
    for (const f of files.sort(compareCodePoints)) {
      out.push({ path: rel + f, text: decoder.decode(readFileSync(join(dir, f))) });
    }
    for (const d of dirs.sort(compareCodePoints)) walk(join(dir, d), `${rel}${d}/`);
  };
  walk(root, '');
  return out;
}
