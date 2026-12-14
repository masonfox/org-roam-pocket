/**
 * Compare two org-roam indexes (port and extension of the spike's compare.py).
 *
 * Categories: files (by path); nodes (missing / extra by id); node fields
 * (matched ids whose title, file, level, aliases, tags or olp differ: one entry
 * per field); aliases and tags ((node id, value) multisets); links
 * ((source, dest, type) multiset, also broken down per type).
 */
import { compareCodePoints } from '@org-roam-pocket/org';

export interface IndexNode {
  id: string;
  title: string;
  file: string;
  level: number;
  olp: string[] | null;
  aliases: string[];
  tags: string[];
}

export interface IndexLink {
  source: string;
  dest: string;
  type: string;
}

export interface IndexData {
  files: string[];
  nodes: IndexNode[];
  links: IndexLink[];
}

export const NODE_FIELDS = ['title', 'file', 'level', 'aliases', 'tags', 'olp'] as const;
export type NodeField = (typeof NODE_FIELDS)[number];

export interface SetDiff<T> {
  truth: number;
  candidate: number;
  matched: number;
  missing: T[];
  extra: T[];
}

export interface FieldDiff {
  id: string;
  file: string;
  field: NodeField;
  truth: unknown;
  candidate: unknown;
}

export interface Report {
  files: SetDiff<string>;
  nodes: SetDiff<string>;
  fields: FieldDiff[];
  aliases: SetDiff<[string, string]>;
  tags: SetDiff<[string, string]>;
  links: SetDiff<IndexLink>;
  linksByType: Map<string, SetDiff<IndexLink>>;
  mismatches: number;
}

const SEP = '\u0000';

/** Multiset difference of keyed items: matched count, items only in truth, items only in candidate. */
function multisetDiff<T>(truth: T[], cand: T[], key: (t: T) => string): SetDiff<T> {
  const count = new Map<string, number>();
  for (const t of cand) count.set(key(t), (count.get(key(t)) ?? 0) + 1);
  const missing: T[] = [];
  let matched = 0;
  for (const t of truth) {
    const k = key(t);
    const n = count.get(k) ?? 0;
    if (n > 0) {
      count.set(k, n - 1);
      matched++;
    } else {
      missing.push(t);
    }
  }
  const extra: T[] = [];
  for (const c of cand) {
    const k = key(c);
    const n = count.get(k) ?? 0;
    if (n > 0) {
      count.set(k, n - 1);
      extra.push(c);
    }
  }
  const order = (a: T, b: T) => compareCodePoints(key(a), key(b));
  return {
    truth: truth.length,
    candidate: cand.length,
    matched,
    missing: missing.sort(order),
    extra: extra.sort(order),
  };
}

function normField(field: NodeField, v: unknown): string {
  if (field === 'aliases' || field === 'tags')
    return JSON.stringify([...((v as string[]) ?? [])].sort(compareCodePoints));
  if (field === 'olp') return JSON.stringify(v && (v as string[]).length ? v : null);
  return JSON.stringify(v);
}

export function compare(truth: IndexData, cand: IndexData): Report {
  const files = multisetDiff(truth.files, cand.files, (f) => f);
  const tn = new Map(truth.nodes.map((n) => [n.id, n]));
  const cn = new Map(cand.nodes.map((n) => [n.id, n]));
  // Multiset over the original rows: a duplicated id counts as extra (or missing).
  const nodes = multisetDiff(
    truth.nodes.map((n) => n.id),
    cand.nodes.map((n) => n.id),
    (id) => id,
  );

  const fields: FieldDiff[] = [];
  for (const id of [...tn.keys()].sort(compareCodePoints)) {
    const a = tn.get(id) as IndexNode;
    const b = cn.get(id);
    if (!b) continue;
    for (const field of NODE_FIELDS) {
      if (normField(field, a[field]) !== normField(field, b[field])) {
        fields.push({ id, file: a.file, field, truth: a[field], candidate: b[field] });
      }
    }
  }

  const pairs = (d: IndexData, f: 'aliases' | 'tags') =>
    d.nodes.flatMap((n) => n[f].map((v) => [n.id, v] as [string, string]));
  const pairKey = (p: [string, string]) => p.join(SEP);
  const aliases = multisetDiff(pairs(truth, 'aliases'), pairs(cand, 'aliases'), pairKey);
  const tags = multisetDiff(pairs(truth, 'tags'), pairs(cand, 'tags'), pairKey);

  const linkKey = (l: IndexLink) => [l.source, l.dest, l.type].join(SEP);
  const links = multisetDiff(truth.links, cand.links, linkKey);
  const types = [...new Set([...truth.links, ...cand.links].map((l) => l.type))].sort(
    compareCodePoints,
  );
  const linksByType = new Map(
    types.map((t) => [
      t,
      multisetDiff(
        truth.links.filter((l) => l.type === t),
        cand.links.filter((l) => l.type === t),
        linkKey,
      ),
    ]),
  );

  const mismatches =
    files.missing.length +
    files.extra.length +
    nodes.missing.length +
    nodes.extra.length +
    fields.length +
    aliases.missing.length +
    aliases.extra.length +
    tags.missing.length +
    tags.extra.length +
    links.missing.length +
    links.extra.length;
  return { files, nodes, fields, aliases, tags, links, linksByType, mismatches };
}

/**
 * Link types printed by name in counts-only output: org-roam's own types and
 * Org's built-in link types. Any other type (an arbitrary string from a
 * supplied database) is counted under `OTHER_LINK_TYPE`, never printed.
 */
export const KNOWN_LINK_TYPES: readonly string[] = [
  'id',
  'file',
  'fuzzy',
  'custom-id',
  'roam',
  'cite',
  'http',
  'https',
  'ftp',
  'mailto',
  'news',
  'doi',
  'attachment',
  'help',
  'info',
  'shell',
  'elisp',
];
export const OTHER_LINK_TYPE = 'other';

/** One report row: a {@link SetDiff} with its missing / extra items counted. */
interface RowCounts {
  truth: number;
  candidate: number;
  matched: number;
  missing: number;
  extra: number;
}

function rowCounts(d: SetDiff<unknown>): RowCounts {
  return { ...d, missing: d.missing.length, extra: d.extra.length };
}

/** Per-type link rows for counts-only output: fixed labels, unknown types summed. */
function countsOnlyLinkTypes(byType: Map<string, SetDiff<IndexLink>>): [string, RowCounts][] {
  const rows = new Map<string, RowCounts>();
  for (const [t, d] of byType) {
    const label = KNOWN_LINK_TYPES.find((k) => k === t) ?? OTHER_LINK_TYPE;
    const acc = rows.get(label);
    rows.set(
      label,
      acc
        ? {
            truth: acc.truth + d.truth,
            candidate: acc.candidate + d.candidate,
            matched: acc.matched + d.matched,
            missing: acc.missing + d.missing.length,
            extra: acc.extra + d.extra.length,
          }
        : rowCounts(d),
    );
  }
  const order = (l: string) =>
    l === OTHER_LINK_TYPE ? KNOWN_LINK_TYPES.length : KNOWN_LINK_TYPES.indexOf(l);
  return [...rows].sort(([a], [b]) => order(a) - order(b));
}

/**
 * Human-readable report. With `details` false it prints counts only: no ids,
 * titles, paths, link targets or unrecognised link type strings (safe for a
 * private corpus).
 */
export function formatReport(
  name: string,
  r: Report,
  opts: { details: boolean; examples: number },
): string {
  const lines: string[] = [];
  const pad = (s: string | number, w: number) => String(s).padStart(w);
  const row = (label: string, d: RowCounts, differ: number | '-' = '-') =>
    `${label.padEnd(24)}${pad(d.truth, 8)}${pad(d.candidate, 8)}${pad(d.matched, 8)}${pad(d.missing, 8)}${pad(d.extra, 8)}${pad(differ, 8)}`;
  lines.push(`=== ${name} ===`);
  lines.push(
    `${'category'.padEnd(24)}${pad('truth', 8)}${pad('cand', 8)}${pad('match', 8)}${pad('miss', 8)}${pad('extra', 8)}${pad('differ', 8)}`,
  );
  lines.push(row('files', rowCounts(r.files)));
  lines.push(row('nodes', rowCounts(r.nodes), new Set(r.fields.map((f) => f.id)).size));
  lines.push(row('aliases', rowCounts(r.aliases)));
  lines.push(row('tags', rowCounts(r.tags)));
  lines.push(row('links', rowCounts(r.links)));
  const byType = opts.details
    ? [...r.linksByType].map(([t, d]): [string, RowCounts] => [t, rowCounts(d)])
    : countsOnlyLinkTypes(r.linksByType);
  for (const [t, d] of byType) lines.push(row(`  type=${t}`, d));
  const byField = NODE_FIELDS.map(
    (f) => `${f}=${r.fields.filter((d) => d.field === f).length}`,
  ).join(' ');
  lines.push(`node fields differing: ${byField}`);
  lines.push(`TOTAL mismatches: ${r.mismatches}`);

  if (opts.details) {
    const k = opts.examples;
    const section = <T>(title: string, items: T[], fmt: (t: T) => string) => {
      if (!items.length) return;
      lines.push(`-- ${title} (${items.length}), first ${Math.min(k, items.length)}:`);
      for (const it of items.slice(0, k)) lines.push(`   ${fmt(it)}`);
    };
    section('files missing', r.files.missing, (f) => f);
    section('files extra', r.files.extra, (f) => f);
    section('nodes missing', r.nodes.missing, (id) => id);
    section('nodes extra', r.nodes.extra, (id) => id);
    for (const f of NODE_FIELDS) {
      section(
        `nodes differing: ${f}`,
        r.fields.filter((d) => d.field === f),
        (d) =>
          `${d.id}  ${d.file}  truth=${JSON.stringify(d.truth)} cand=${JSON.stringify(d.candidate)}`,
      );
    }
    const pair = ([id, v]: [string, string]) => `${id}  ${JSON.stringify(v)}`;
    section('aliases missing', r.aliases.missing, pair);
    section('aliases extra', r.aliases.extra, pair);
    section('tags missing', r.tags.missing, pair);
    section('tags extra', r.tags.extra, pair);
    const link = (l: IndexLink) => `${l.source} -> ${l.dest}  (type ${l.type})`;
    section('links missing', r.links.missing, link);
    section('links extra', r.links.extra, link);
  }
  return lines.join('\n');
}
