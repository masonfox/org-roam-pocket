// Writes fixtures/journal/notes/journal/*.org from the cases (run once by hand
// after a reviewed change: `npx tsx packages/org/test/write-journal-golden.ts`).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { applyJournalCase } from './journal-golden';
import { JOURNAL_CASES } from './journal-cases';

const root = fileURLToPath(new URL('../../../fixtures/journal/', import.meta.url));
for (const c of JOURNAL_CASES) {
  const before = c.before ? readFileSync(`${root}before/journal/${c.day}.org`, 'utf8') : null;
  writeFileSync(`${root}notes/journal/${c.day}.org`, applyJournalCase(c, before));
  console.log(`wrote fixtures/journal/notes/journal/${c.day}.org`);
}
