// Writes fixtures/moc-link/notes/ from fixtures/moc-link/before/ and the steps
// (run by hand after a reviewed change: `npx tsx packages/org/test/write-moc-link-golden.ts`).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyMocLinkStep } from './moc-link-golden';
import { MOC_LINK_STEPS } from './moc-link-cases';

const root = fileURLToPath(new URL('../../../fixtures/moc-link/', import.meta.url));
const files = new Map<string, string>();
for (const dir of ['maps', 'permanent']) {
  for (const name of readdirSync(`${root}before/${dir}`)) {
    files.set(`${dir}/${name}`, readFileSync(`${root}before/${dir}/${name}`, 'utf8'));
  }
}
for (const step of MOC_LINK_STEPS) applyMocLinkStep(files, step);
for (const [path, text] of files) {
  mkdirSync(dirname(`${root}notes/${path}`), { recursive: true });
  writeFileSync(`${root}notes/${path}`, text);
  console.log(`wrote fixtures/moc-link/notes/${path}`);
}
