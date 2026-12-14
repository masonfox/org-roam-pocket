// Regenerate fixtures/golden/edge-notes.json (npm run golden).
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { indexCorpus, stringifyPyJson, toRoamIndex } from '../src/index';
import { readCorpus } from './corpus';

const root = fileURLToPath(new URL('../../../fixtures/', import.meta.url));
mkdirSync(`${root}golden`, { recursive: true });
writeFileSync(
  `${root}golden/edge-notes.json`,
  stringifyPyJson(toRoamIndex(indexCorpus(readCorpus(`${root}edge-notes`)))) + '\n',
);
console.log('wrote fixtures/golden/edge-notes.json');
