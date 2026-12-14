// Test helper: read a fixture directory in the indexer's walk order.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  compareCodePoints,
  isIndexableDirName,
  isIndexableFileName,
  type SourceFile,
} from '../src/index';

const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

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
