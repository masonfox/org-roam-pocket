// Golden output for fixtures/edge-notes, in the spike's JSON format
// (byte-identical to the Python indexer's output). Regenerate with
// `npm run golden` after a deliberate, oracle-checked change.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { indexCorpus, stringifyPyJson, toRoamIndex } from '../src/index';
import { readCorpus } from './corpus';

const root = fileURLToPath(new URL('../../../fixtures/', import.meta.url));

describe('golden: fixtures/edge-notes', () => {
  it('matches fixtures/golden/edge-notes.json', () => {
    const actual =
      stringifyPyJson(toRoamIndex(indexCorpus(readCorpus(`${root}edge-notes`)))) + '\n';
    expect(actual).toBe(readFileSync(`${root}golden/edge-notes.json`, 'utf8'));
  });
});
