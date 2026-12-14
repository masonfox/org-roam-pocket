import { describe, expect, it } from 'vitest';
import {
  classifyNoteType,
  computeBacklinks,
  indexCorpus,
  nodeTypes,
  SNIPPET_MAX,
  snippetAround,
} from '../src/index';

const org = (...lines: string[]) => lines.join('\n') + '\n';

describe('note type classification', () => {
  it('uses file tags first', () => {
    expect(classifyNoteType('permanent/sample_topic.org', ['moc'])).toBe('moc');
    expect(classifyNoteType('x.org', ['journal', 'daily'])).toBe('journal');
    expect(classifyNoteType('x.org', ['literature'])).toBe('literature');
    expect(classifyNoteType('x.org', ['person'])).toBe('person');
  });

  it('then the top-level directory', () => {
    expect(classifyNoteType('journal/2026-12-13.org', [])).toBe('journal');
    expect(classifyNoteType('people/sample_person.org', [])).toBe('person');
    expect(classifyNoteType('maps/sample_topic.org', [])).toBe('moc');
    expect(classifyNoteType('literature/sample_novel.org', [])).toBe('literature');
    expect(classifyNoteType('permanent/sample_idea.org', [])).toBe('note');
  });

  it('then defaults to note', () => {
    expect(classifyNoteType('inbox.org', [])).toBe('note');
    expect(classifyNoteType('misc/people/x.org', [])).toBe('note');
  });

  it('gives heading nodes their file’s type', () => {
    const idx = indexCorpus([
      {
        path: 'journal/2026-12-13.org',
        text: org('* Topic :person:', ':PROPERTIES:', ':ID: h1', ':END:'),
      },
    ]);
    expect(nodeTypes(idx).get('h1')).toBe('journal');
  });
});

describe('backlinks', () => {
  const idx = indexCorpus([
    {
      path: 'journal/2026-12-13.org',
      text: org(
        ':PROPERTIES:',
        ':ID:       2026-12-13',
        ':END:',
        '#+title: December, 13 2026 (Sun)',
        '#+filetags: :journal:daily:',
        '',
        '* Sample topic',
        'Lunch with [[id:p1][Sample Person]] about the plan.',
        'Again [[id:p1][Sample Person]].',
      ),
    },
    {
      path: 'people/sample_person.org',
      text: org(':PROPERTIES:', ':ID: p1', ':END:', '#+title: Sample Person', '[[id:p1]]'),
    },
    {
      path: 'permanent/idea.org',
      text: org(
        ':PROPERTIES:',
        ':ID: n1',
        ':END:',
        '#+title: Sample Idea',
        'See [[id:p1]] and https://example.com',
      ),
    },
    { path: 'loose.org', text: org('#+title: No node', '[[id:p1]]') },
  ]);
  const bl = computeBacklinks(idx);

  it('lists each linking node once with title and type, and a snippet for journal sources', () => {
    expect(bl.get('p1')).toEqual([
      {
        sourceId: '2026-12-13',
        sourceTitle: 'December, 13 2026 (Sun)',
        sourceType: 'journal',
        snippet: 'Lunch with Sample Person about the plan.',
      },
      { sourceId: 'n1', sourceTitle: 'Sample Idea', sourceType: 'note' },
    ]);
  });

  it('ignores self-links, non-id links and files without a node', () => {
    expect(bl.get('n1')).toBeUndefined();
    expect([...bl.keys()]).toEqual(['p1']);
  });

  it('windows long snippets around the link', () => {
    const line = `${'a'.repeat(200)} [[id:p1][Target]] ${'b'.repeat(200)}`;
    const start = line.indexOf('[[');
    const s = snippetAround(line, start, line.indexOf(']]', start + 10) + 2, 60);
    expect(s).toContain('Target');
    expect(s.startsWith('…')).toBe(true);
    expect(s.endsWith('…')).toBe(true);
    expect(s.length).toBeLessThanOrEqual(60);
  });

  it('keeps snippets within the default budget, ellipses included, without splitting pairs', () => {
    const loneSurrogate = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    for (const [run, pad] of [
      ['a', ''],
      ['\u{1F600}', ''],
      ['\u{1F600}', 'x'],
    ] as const) {
      for (const [l, r] of [
        [240, 240],
        [0, 300],
        [300, 0],
        [7, 300],
        [300, 7],
      ] as const) {
        const line = `${pad}${run.repeat(l)} [[id:p1][Target]] ${run.repeat(r)}`;
        const start = line.indexOf('[[');
        const s = snippetAround(line, start, line.indexOf(']]', start) + 2);
        expect(s.length, `${run} ${l}/${r}`).toBeLessThanOrEqual(SNIPPET_MAX);
        expect(s).toContain('Target');
        expect(s).not.toMatch(loneSurrogate);
      }
    }
    expect(
      snippetAround(`${'a'.repeat(240)} [[id:p1][T]] ${'b'.repeat(240)}`, 241, 254),
    ).toHaveLength(SNIPPET_MAX);
  });

  it('drops heading stars and list bullets from snippets', () => {
    expect(snippetAround('- item [[id:p1][P]]', 7, 19)).toBe('item P');
    expect(snippetAround('** Head [[id:p1][P]]', 8, 20)).toBe('Head P');
  });
});

describe('fixtures/edge-notes', () => {
  it('gives the person a journal backlink with a snippet, and classifies every template type', async () => {
    const { readCorpus } = await import('./corpus');
    const { fileURLToPath } = await import('node:url');
    const idx = indexCorpus(
      readCorpus(fileURLToPath(new URL('../../../fixtures/edge-notes', import.meta.url))),
    );
    const person = idx.nodes.find((n) => n.title === 'Sample Person');
    const rows = computeBacklinks(idx).get(person?.id ?? '') ?? [];
    expect(rows.find((r) => r.sourceType === 'journal')).toEqual({
      sourceId: '2026-12-13',
      sourceTitle: 'December, 13 2026 (Sun)',
      sourceType: 'journal',
      snippet: 'Lunch with Sample Person about Sample Topic (MOC).',
    });
    const types = nodeTypes(idx);
    const typeOf = (title: string) => types.get(idx.nodes.find((n) => n.title === title)?.id ?? '');
    expect(typeOf('Sample Person')).toBe('person');
    expect(typeOf('Sample Topic (MOC)')).toBe('moc');
    expect(typeOf('Sample Novel')).toBe('literature');
    expect(typeOf('Sample Idea')).toBe('note');
    expect(typeOf('Sample Map Kept Under Permanent')).toBe('moc'); // tag beats directory
  });
});
