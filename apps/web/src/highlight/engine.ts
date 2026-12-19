/**
 * The tokenizer: runs a `@codemirror/legacy-modes` stream parser over a block
 * of code and returns runs. Lazy chunk (it pulls `StringStream`), shared with
 * the editor in slice 4. It never alters text: the runs concatenate to the
 * input exactly.
 */
import { StringStream } from '@codemirror/language';
import type { Parser } from './languages.ts';

export type SynToken = 'keyword' | 'string' | 'function' | 'number' | 'type' | 'comment';
export interface Run {
  text: string;
  /** null: plain ink. */
  token: SynToken | null;
}

const DIRECT: Readonly<Record<string, SynToken>> = {
  keyword: 'keyword',
  controlKeyword: 'keyword',
  definitionKeyword: 'keyword',
  modifier: 'keyword',
  operatorKeyword: 'keyword',
  moduleKeyword: 'keyword',
  string: 'string',
  regexp: 'string',
  'string-2': 'string',
  number: 'number',
  bool: 'number',
  null: 'number',
  atom: 'number',
  def: 'function',
  builtin: 'function',
  function: 'function',
  typeName: 'type',
  className: 'type',
  namespace: 'type',
  type: 'type',
  'variable-3': 'type',
  comment: 'comment',
  lineComment: 'comment',
  blockComment: 'comment',
};

/**
 * A stream parser's token name (`keyword`, `variableName.function`,
 * `string comment`) to one of the six tokens, or null for ink. The most
 * specific (last) dotted part that is known wins, so `variableName.function`
 * is a function.
 */
export function tokenFor(name: string | null | undefined): SynToken | null {
  if (!name) return null;
  for (const word of name.split(/\s+/u)) {
    const parts = word.split('.');
    for (const part of parts.reverse()) {
      const hit = Object.hasOwn(DIRECT, part) ? DIRECT[part] : undefined;
      if (hit) return hit;
    }
  }
  return null;
}

/** Tokenizes `code` with `parser`; adjacent runs of one token are merged. */
export function tokenize(parser: Parser, code: string): Run[] {
  const runs: Run[] = [];
  const push = (text: string, token: SynToken | null): void => {
    if (!text) return;
    const last = runs[runs.length - 1];
    if (last && last.token === token) last.text += text;
    else runs.push({ text, token });
  };
  const indentUnit = 2;
  const state: unknown = parser.startState ? parser.startState(indentUnit) : {};
  code.split('\n').forEach((line, n) => {
    if (n > 0) push('\n', null);
    if (!line) {
      parser.blankLine?.(state, indentUnit);
      return;
    }
    const stream = new StringStream(line, 4, indentUnit);
    while (!stream.eol()) {
      const at = stream.pos;
      stream.start = at;
      const name = parser.token(stream, state);
      // A parser that does not advance would loop forever: step one character.
      if (stream.pos <= at) stream.pos = at + 1;
      push(line.slice(at, stream.pos), tokenFor(name));
    }
  });
  return runs;
}
