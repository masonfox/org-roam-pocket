/**
 * Task 3.4 proof: the lint rule banning color literals outside the token file
 * fails on a sample violation. The fixtures in lint-fixtures/ are linted
 * programmatically with the repository's real eslint.config.js (the same config
 * `npm run lint` uses); `ignore: false` lifts the global ignore that keeps the
 * deliberate violations out of `npm run lint`.
 */
import { ESLint } from 'eslint';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findColorLiterals } from '../../../eslint-rules/no-color-literals.js';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const RULE = 'local/no-color-literals';
const eslint = new ESLint({ cwd: ROOT, ignore: false });

async function lint(rel: string) {
  const [result] = await eslint.lintFiles([rel]);
  if (!result) throw new Error(`no lint result for ${rel}`);
  return result;
}

function colorErrors(result: ESLint.LintResult) {
  return result.messages
    .filter((m) => m.ruleId === RULE)
    .map((m) => ({ line: m.line, column: m.column, severity: m.severity, message: m.message }));
}

describe('local/no-color-literals', () => {
  it('fails lint on the TSX sample violation (string, style object, template, JSX text)', async () => {
    const result = await lint('apps/web/test/lint-fixtures/violation.tsx');
    const errors = colorErrors(result);
    expect(result.errorCount).toBe(4);
    expect(errors.every((e) => e.severity === 2)).toBe(true);
    expect(errors.map((e) => [e.line, e.column])).toEqual([
      [6, 25],
      [6, 61],
      [7, 36],
      [7, 57],
    ]);
    expect(errors[0]!.message).toBe(
      "Color literal '#ff0000' outside the token file: use a token (a Tailwind token utility or var(--name) from styles/tokens.css).",
    );
    expect(errors.map((e) => e.message.match(/'([^']+)'/)?.[1])).toEqual([
      '#ff0000',
      'rgb()',
      'hsl()',
      '#abc',
    ]);
  });

  it('fails lint on the CSS sample violation, but not on the ID selector or the comment', async () => {
    const result = await lint('apps/web/test/lint-fixtures/violation.css');
    const errors = colorErrors(result);
    expect(errors.map((e) => [e.line, e.message.match(/'([^']+)'/)?.[1]])).toEqual([
      [3, '#1c1b19'],
      [4, 'rgba()'],
      [5, '#00000080'],
    ]);
    expect(result.errorCount).toBe(3);
  });

  it('reports literals hidden behind string escapes, once', async () => {
    const code = [
      "export const a = '\\x23fff';",
      'export const b = `\\u0023abc`;',
      "export const c = 'rgb\\x28 0 0 0)';",
      "export const d = '#fff';",
    ].join('\n');
    const [result] = await eslint.lintText(code, { filePath: 'apps/web/src/escaped.ts' });
    const errors = colorErrors(result!);
    expect(errors.map((e) => [e.line, e.message.match(/'([^']+)'/)?.[1]])).toEqual([
      [1, '#fff'],
      [2, '#abc'],
      [3, 'rgb()'],
      [4, '#fff'],
    ]);
  });

  it('reports the runtime string only: no double report, no invented literal', async () => {
    const code = [
      "export const a = '#fff\\x66ff';",
      "export const b = '#fff\\x7a';",
      'export const c = `#fff\\x7a`;',
    ].join('\n');
    const [result] = await eslint.lintText(code, { filePath: 'apps/web/src/escaped.ts' });
    const errors = colorErrors(result!);
    expect(errors.map((e) => [e.line, e.message.match(/'([^']+)'/)?.[1]])).toEqual([
      [1, '#ffffff'],
    ]);
  });

  it('scans tagged templates by raw text and cooked value, each literal once', async () => {
    const code = [
      'export const a = String.raw`#fff\\x7a`;',
      'export const b = tag`\\x23abc #abc`;',
      'export const c = tag`#ddd`;',
      'declare function tag(s: TemplateStringsArray): string;',
      // String.raw sees only the raw text, where there is no colour.
      'export const d = String.raw`\\x23fff`;',
    ].join('\n');
    const [result] = await eslint.lintText(code, { filePath: 'apps/web/src/tagged.ts' });
    expect(colorErrors(result!).map((e) => [e.line, e.message.match(/'([^']+)'/)?.[1]])).toEqual([
      [1, '#fff'],
      [2, '#abc'],
      [3, '#ddd'],
    ]);
  });

  it('does not let a type-only String binding shadow String.raw', async () => {
    const code = [
      "import type { String } from './string-types';",
      'export const a = String.raw`\\x23fff`;',
      'export function b() {',
      "  type String = 'not a value';",
      '  return String.raw`\\x23abc`;',
      '}',
    ].join('\n');
    const [result] = await eslint.lintText(code, { filePath: 'apps/web/src/raw-type.ts' });
    expect(colorErrors(result!)).toEqual([]);
  });

  it('treats only the built-in String.raw as raw-only', async () => {
    const code = [
      "export const a = String['raw']`\\x23fff`;",
      'export function b(String: { raw: (s: TemplateStringsArray) => string }) {',
      '  return String.raw`\\x23abc`;',
      '}',
    ].join('\n');
    const [result] = await eslint.lintText(code, { filePath: 'apps/web/src/raw.ts' });
    // String['raw'] is the built-in: no colour in its raw text. The parameter
    // named String is not, so the cooked #abc counts.
    expect(colorErrors(result!).map((e) => [e.line, e.message.match(/'([^']+)'/)?.[1]])).toEqual([
      [3, '#abc'],
    ]);
  });

  it('exempts fragment-only JSX href values, and nothing else', async () => {
    const code = [
      'export const A = () => (',
      '  <>',
      '    <a href="#abc">one</a>',
      '    <a href="&#35;add">two</a>',
      '    <a data-target="#abc" style={{ color: "#abc" }}>three</a>',
      '    <a href="#abc def">four</a>',
      "    <a href={'#abc'} style={{ color: '#abc' }}>five</a>",
      '    <a href={`#abc`}>six</a>',
      '  </>',
      ');',
    ].join('\n');
    const [result] = await eslint.lintText(code, { filePath: 'apps/web/src/links.tsx' });
    expect(colorErrors(result!).map((e) => [e.line, e.message.match(/'([^']+)'/)?.[1]])).toEqual([
      [5, '#abc'],
      [5, '#abc'],
      [6, '#abc'],
      [7, '#abc'],
    ]);
  });

  it('gives .jsx files under apps/web the browser globals', async () => {
    const [result] = await eslint.lintText(
      'export const X = () => <div>{window.innerWidth}</div>;\n',
      { filePath: 'apps/web/src/width.jsx' },
    );
    expect(result!.messages.filter((m) => m.ruleId === 'no-undef')).toEqual([]);
  });

  it('lints .jsx files too, parsing their JSX', async () => {
    const [result] = await eslint.lintText(
      "export const X = () => <div style={{ color: '#fff' }} />;\n",
      { filePath: 'apps/web/src/inline.jsx' },
    );
    expect(result!.messages.filter((m) => m.fatal)).toEqual([]);
    expect(colorErrors(result!).map((e) => e.message.match(/'([^']+)'/)?.[1])).toEqual(['#fff']);
  });

  it('passes token-only TSX and CSS', async () => {
    for (const rel of [
      'apps/web/test/lint-fixtures/clean.tsx',
      'apps/web/test/lint-fixtures/clean.css',
    ]) {
      const result = await lint(rel);
      expect(result.messages, rel).toEqual([]);
    }
  });

  it('exempts the token file and the two generated theme files, and only those', async () => {
    for (const rel of [
      'apps/web/src/styles/tokens.css',
      'apps/web/src/styles/themes.generated.css',
      'apps/web/src/styles/themes.generated.ts',
    ]) {
      const config = await eslint.calculateConfigForFile(rel);
      expect(config?.rules?.[RULE], rel).toBeUndefined();
    }
    for (const rel of [
      'apps/web/src/app.css',
      'apps/web/src/styles/tailwind-theme.css',
      'apps/web/src/styles/themes.other.css',
      'apps/web/src/styles/themes.other.ts',
      'scripts/gen-themes.mjs',
      'apps/web/src/components/Button.tsx',
      'apps/api/src/server.ts',
    ]) {
      const config = await eslint.calculateConfigForFile(rel);
      expect(config?.rules?.[RULE]?.[0], rel).toBe(2);
    }
  });

  it('the app sources themselves are clean', async () => {
    const results = await eslint.lintFiles(['apps/web/src']);
    const hits = results.flatMap((r) =>
      r.messages.filter((m) => m.ruleId === RULE).map((m) => `${r.filePath}:${m.line}`),
    );
    expect(hits).toEqual([]);
    expect(results.some((r) => r.filePath.endsWith('app.css'))).toBe(true);
  });
});

describe('findColorLiterals', () => {
  it.each([
    ['#abc', ['#abc']],
    ['#abcd #aabbcc #aabbccdd', ['#abcd', '#aabbcc', '#aabbccdd']],
    ['shadow-[0_0_0_#fff]', ['#fff']],
    ['shadow-[#fff_0_0_0]', ['#fff']],
    ["[background:url('/img/[x].svg')_#fff]", ['#fff']],
    ["[background:url('/img/a\\'b.svg')_#fff]", ['#fff']],
    ['md:[box-shadow:0_0_0_#abc]', ['#abc']],
    ['[--tone2:0_#fff]', ['#fff']],
    ['[--tone2:#fff_!important]', ['#fff']],
    ['md:shadow-[0_0_0_#abc]', ['#abc']],
    ['[&>p]:shadow-[0_0_0_#fff]', ['#fff']],
    ['supports-[display:grid]:[--tone:0_#fff]', ['#fff']],
    ['has-[:focus-visible]:shadow-[0_0_0_#abc]', ['#abc']],
    ['[&:focus]:shadow-[0_0_0_#abc]', ['#abc']],
    ['[&>span]:[box-shadow:0_0_0_#abc]', ['#abc']],
    ['group-hover/card:shadow-[0_0_0_#fff]', ['#fff']],
    ['supports-[color:_#abc]:block', ['#abc']],
    ['supports-[(color:_#abc)_and_(display:_grid)]:block', ['#abc']],
    ['[background:#fff_url(/img/logo_#abc.svg)]', ['#fff']],
    ['[background:url(/foo\\(.svg)_#abc]', ['#abc']],
    ['bg-[linear-gradient(#aabbcc_0%,_#112233_100%)]', ['#aabbcc', '#112233']],
    [
      'rgb(0 0 0) RGBA(0,0,0,1) hsl(1 2% 3%) oklch(50% 0.1 200)',
      ['rgb(', 'RGBA(', 'hsl(', 'oklch('],
    ],
  ])('finds %s', (text, expected) => {
    expect(findColorLiterals(text).map((m) => m.literal)).toEqual(expected);
  });

  it.each([
    '#main',
    '#12',
    '#abcde',
    'issue #3.4',
    '#abc_section',
    'items [#abc_section]',
    'items -[#abc_section]',
    '[&>#abc_section]:block',
    '[&_#abc]:block',
    '[&>#abc]:block',
    'has-[#abc]:block',
    "bg-[url('/img/asset_rgb(1).svg')]",
    'bg-[url(/img/asset_rgb(1).svg)]',
    'bg-[url(/foo_#abc.svg)]',
    '[background:linear-gradient(var(--ink),var(--ink)),_url(/img/asset_rgb(1).svg)]',
    'https://example.test/#abc_def',
    '&#123;',
    'color-mix(in srgb, var(--ink) 5%, transparent)',
    'var(--accent)',
  ])('ignores %s', (text) => {
    expect(findColorLiterals(text)).toEqual([]);
  });
});
