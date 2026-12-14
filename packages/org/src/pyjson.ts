import { compareCodePoints } from './pycompat';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/**
 * Serialise like Python's `json.dumps(value, ensure_ascii=False, indent=1,
 * sort_keys=True)` (keys sorted by code point). Golden files and the
 * conformance suite use this format so output can be diffed byte for byte
 * against the spike's Python indexer.
 */
export function stringifyPyJson(value: unknown, indent = 1): string {
  const pad = (depth: number) => ' '.repeat(indent * depth);
  const walk = (v: Json, depth: number): string => {
    if (v === null) return 'null';
    if (typeof v === 'string' || typeof v === 'boolean') return JSON.stringify(v);
    if (typeof v === 'number') {
      if (!Number.isInteger(v)) throw new Error('stringifyPyJson: only integers are supported');
      return String(v);
    }
    if (Array.isArray(v)) {
      if (v.length === 0) return '[]';
      return `[\n${v.map((x) => pad(depth + 1) + walk(x, depth + 1)).join(',\n')}\n${pad(depth)}]`;
    }
    const keys = Object.keys(v)
      .filter((k) => v[k] !== undefined)
      .sort(compareCodePoints);
    if (keys.length === 0) return '{}';
    return `{\n${keys
      .map((k) => `${pad(depth + 1)}${JSON.stringify(k)}: ${walk(v[k] as Json, depth + 1)}`)
      .join(',\n')}\n${pad(depth)}}`;
  };
  return walk(value as Json, 0);
}
