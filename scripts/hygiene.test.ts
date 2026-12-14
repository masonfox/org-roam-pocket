import { describe, expect, it } from 'vitest';
import { checkTree, formatFinding, isCi, type TreeEntry } from './hygiene';

// Built at runtime so this file itself stays clean under the rules it tests.
const UUID = ['abcdef01', '2345', '4789', '8abc', 'def012345678'].join('-');
const KEY_HEADER = ['-----BEGIN', 'OPENSSH', 'PRIVATE', 'KEY-----'].join(' ');

const cleanTree: TreeEntry[] = [
  { path: 'README.md', content: '# Title\n\nNo secrets here.\n' },
  { path: 'packages/org/src/index.ts', content: "export const x = 'node-a';\n" },
  { path: 'fixtures/edge-notes/a.org', content: `:PROPERTIES:\n:ID: ${UUID}\n:END:\n` },
  { path: 'fixtures/golden/edge-notes.json', content: `{"id": "${UUID}"}\n` },
  {
    path: 'docs/key-rotation.md',
    content: 'Mention of BEGIN OPENSSH PRIVATE KEY without armor.\n',
  },
  { path: 'assets/logo.png', content: new Uint8Array([0x89, 0x50, 0x00, 0x01]) },
];

const rules = (tree: TreeEntry[]) => checkTree(tree).map((f) => f.rule);

describe('hygiene', () => {
  it('passes a clean tree', () => {
    expect(checkTree(cleanTree)).toEqual([]);
  });

  it('fails on an .org file outside fixtures/', () => {
    const tree = [...cleanTree, { path: 'notes/idea.org', content: '#+title: x\n' }];
    expect(rules(tree)).toEqual(['org-outside-fixtures']);
    expect(rules([{ path: 'Upper.ORG', content: '' }])).toEqual(['org-outside-fixtures']);
  });

  it('fails on index files anywhere, including fixtures/', () => {
    expect(rules([...cleanTree, { path: 'data/org-roam.db', content: '' }])).toEqual([
      'index-file',
    ]);
    expect(rules([{ path: 'fixtures/x/cache.db', content: '' }])).toEqual(['index-file']);
    expect(rules([{ path: 'org-roam.db-journal', content: '' }])).toEqual(['index-file']);
    expect(rules([{ path: 'sub/.orgids', content: '' }])).toEqual(['index-file']);
  });

  it('fails on a UUID-shaped string outside fixtures/ and names file and line', () => {
    const tree = [
      ...cleanTree,
      { path: 'apps/api/src/x.ts', content: `a\nb\nconst id = '${UUID.toUpperCase()}';\n` },
    ];
    const findings = checkTree(tree);
    expect(findings).toEqual([
      expect.objectContaining({
        rule: 'uuid-outside-fixtures',
        path: 'apps/api/src/x.ts',
        line: 3,
      }),
    ]);
    const message = findings.map((f) => formatFinding(f, true)).join('\n');
    expect(message).toContain('apps/api/src/x.ts:3');
    expect(message).not.toContain(UUID.slice(0, 8)); // never echo the matched text
  });

  it('fails on a UUID-shaped string in a path outside fixtures/, redacting it', () => {
    expect(rules([{ path: `docs/${UUID}.txt`, content: '' }])).toEqual(['uuid-outside-fixtures']);
    expect(rules([{ path: `a/${UUID}/b.md`, content: 'x\n' }])).toEqual(['uuid-outside-fixtures']);
    expect(rules([{ path: `fixtures/x/${UUID}.txt`, content: '' }])).toEqual([]);
    const text = checkTree([{ path: `notes/${UUID}.org`, content: '' }])
      .map((f) => formatFinding(f, false))
      .join('\n');
    expect(text).toContain('notes/<uuid>.org');
    expect(text).not.toContain(UUID.slice(0, 8));
  });

  it('escapes control characters in reported paths', () => {
    const text = formatFinding(checkTree([{ path: 'a\nb\u001b.org', content: '' }])[0]!, false);
    expect(text).toContain('a\\u000ab\\u001b.org');
    expect(text).not.toContain('\n');
    expect(text).not.toContain('\u001b');
  });

  it('withholds file names for path rules in CI, keeping rule and extension', () => {
    const tree = [
      { path: 'notes/Synthetic Private Title.org', content: '' },
      { path: 'cache/Synthetic Store.DB', content: '' },
      { path: 'cache/synthetic.db-journal', content: '' },
      { path: 'sub/.orgids', content: '' },
    ];
    const ci = checkTree(tree).map((f) => formatFinding(f, true));
    expect(ci).toEqual([
      'hygiene: org-outside-fixtures: <path withheld> (.org): .org file outside fixtures/',
      'hygiene: index-file: <path withheld> (.db): index or database file',
      'hygiene: index-file: <path withheld> (.db-journal): index or database file',
      'hygiene: index-file: <path withheld> (.orgids): index or database file',
    ]);
    expect(ci.join('\n')).not.toMatch(/Synthetic|synthetic|notes\/|cache\/|sub\//);
    const local = checkTree(tree).map((f) => formatFinding(f, false));
    expect(local[0]).toBe(
      'hygiene: org-outside-fixtures: notes/Synthetic Private Title.org: .org file outside fixtures/',
    );
    expect(local[3]).toContain('sub/.orgids');
  });

  it('withholds the file name in CI for every finding of a withheld file', () => {
    const tree = [
      { path: 'notes/Synthetic Private Title.org', content: `title\n:ID: ${UUID}\n` },
      { path: 'cache/Synthetic Store.db', content: `${UUID}\n` },
      { path: 'docs/synthetic.txt', content: `${UUID}\n` },
    ];
    const ci = checkTree(tree).map((f) => formatFinding(f, true));
    expect(ci).toEqual([
      'hygiene: org-outside-fixtures: <path withheld> (.org): .org file outside fixtures/',
      'hygiene: uuid-outside-fixtures: <path withheld> (.org):2: UUID-shaped string outside fixtures/',
      'hygiene: index-file: <path withheld> (.db): index or database file',
      'hygiene: uuid-outside-fixtures: <path withheld> (.db):1: UUID-shaped string outside fixtures/',
      'hygiene: uuid-outside-fixtures: docs/synthetic.txt:1: UUID-shaped string outside fixtures/',
    ]);
    expect(ci.join('\n')).not.toMatch(/Synthetic|notes\/|cache\//);
  });

  it('detects CI from GITHUB_ACTIONS or CI', () => {
    expect(isCi({ GITHUB_ACTIONS: 'true' })).toBe(true);
    expect(isCi({ CI: '1' })).toBe(true);
    expect(isCi({})).toBe(false);
  });

  it('does not treat longer hex runs as UUIDs', () => {
    expect(rules([{ path: 'a.txt', content: `x${UUID}0\n` }])).toEqual([]);
    expect(rules([{ path: 'a.txt', content: `0${UUID}\n` }])).toEqual([]);
  });

  it('fails on a private key header anywhere, including fixtures/', () => {
    const body = `${KEY_HEADER}\nAAAA\n`;
    expect(rules([...cleanTree, { path: 'deploy/id_ed25519', content: body }])).toEqual([
      'private-key',
    ]);
    expect(rules([{ path: 'fixtures/k.txt', content: body }])).toEqual(['private-key']);
    const rsa = ['-----BEGIN', 'RSA', 'PRIVATE', 'KEY-----'].join(' ');
    expect(rules([{ path: 'k.pem', content: rsa }])).toEqual(['private-key']);
    const pkcs8 = ['-----BEGIN', 'PRIVATE', 'KEY-----'].join(' ');
    expect(rules([{ path: 'k.pem', content: new TextEncoder().encode(pkcs8) }])).toEqual([
      'private-key',
    ]);
  });

  it('applies text rules to UTF-16 text with a BOM', () => {
    const text = `id: ${UUID}\n${KEY_HEADER}\n`;
    const le = new Uint8Array(2 + text.length * 2);
    le.set([0xff, 0xfe]);
    const be = new Uint8Array(2 + text.length * 2);
    be.set([0xfe, 0xff]);
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      le[2 + 2 * i] = c & 0xff;
      le[3 + 2 * i] = c >> 8;
      be[2 + 2 * i] = c >> 8;
      be[3 + 2 * i] = c & 0xff;
    }
    for (const content of [le, be]) {
      expect(rules([{ path: 'notes.txt', content }])).toEqual([
        'uuid-outside-fixtures',
        'private-key',
      ]);
    }
  });

  it('skips text rules for binary files', () => {
    const bin = new TextEncoder().encode(`\0${UUID}\n${KEY_HEADER}`);
    expect(rules([{ path: 'blob.bin', content: bin }])).toEqual([]);
  });
});
