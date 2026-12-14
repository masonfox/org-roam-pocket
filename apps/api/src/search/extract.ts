/**
 * Org text extraction for the full-text index (task 5.2). One section per
 * file preamble and one per heading (the heading's own text up to the next
 * heading), parsed with the read view's parser so heading ordinals match the
 * read view's outline (`outlineOf`: the document's heading blocks in order). Property drawers and `#+keyword` lines
 * are left out; links are indexed as their description; comments and
 * planning lines are left out.
 */
import {
  parseOrgDocument,
  type Block,
  type Inline,
  type ListItem,
  type RoamNode,
} from '@org-roam-pocket/org';

/** Snippet markers: private-use characters, stripped from indexed text. */
export const MARK_START = '\uE000';
export const MARK_END = '\uE001';
const SENTINELS = /[\uE000\uE001]/gu;

export interface Section {
  /** The file node's ID (the result group). */
  fileId: string;
  /** The nearest node with an ID: the heading's, an ancestor heading's, or the file's. */
  nodeId: string;
  /** 0-based ordinal of the heading among the file's headings; -1 for the preamble. */
  headingIx: number;
  /** Heading text, or the file title for the preamble. */
  title: string;
  body: string;
}

function inlinePlain(nodes: readonly Inline[]): string {
  return nodes
    .map((n) => {
      switch (n.t) {
        case 'text':
        case 'verbatim':
        case 'code':
          return n.v;
        case 'timestamp':
          return '';
        case 'link':
          if (n.desc) return inlinePlain(n.desc);
          return n.linkType === 'id' ? '' : n.path;
        default:
          return inlinePlain(n.c);
      }
    })
    .join('');
}

function itemPlain(item: ListItem): string {
  return [item.term ? inlinePlain(item.term) : '', inlinePlain(item.c), blocksPlain(item.children)]
    .filter((s) => s !== '')
    .join('\n');
}

function blockPlain(b: Block): string {
  switch (b.t) {
    case 'paragraph':
      return inlinePlain(b.c);
    case 'list':
      return b.items.map(itemPlain).join('\n');
    case 'table':
      return b.rows
        .filter((r): r is Inline[][] => r !== 'rule')
        .map((r) => r.map(inlinePlain).join(' '))
        .join('\n');
    case 'quote':
    case 'center':
    case 'special':
      return blocksPlain(b.c);
    case 'verse':
      return b.lines.map(inlinePlain).join('\n');
    case 'src':
    case 'example':
    case 'fixed':
    case 'literal':
      return b.v;
    case 'drawer':
      return b.name.toUpperCase() === 'PROPERTIES' ? '' : b.v;
    // Not searchable: keyword lines, planning lines, comments, export blocks, rules.
    default:
      return '';
  }
}

function blocksPlain(blocks: readonly Block[]): string {
  return blocks
    .map(blockPlain)
    .filter((s) => s !== '')
    .join('\n');
}

const clean = (s: string) => s.replace(SENTINELS, '');

/**
 * The sections of one file. `nodes` are the index's nodes of this file (in
 * index order); a file with no node is not searchable (there is nothing to open).
 */
export function sectionsOf(text: string, nodes: readonly RoamNode[]): Section[] {
  const fileNode = nodes.find((n) => n.level === 0) ?? nodes[0];
  if (!fileNode) return [];
  const ids = new Set(nodes.map((n) => n.id));
  const doc = parseOrgDocument(text);
  const out: Section[] = [];
  let pending: Block[] = [];
  let current: Omit<Section, 'body'> = {
    fileId: fileNode.id,
    nodeId: fileNode.id,
    headingIx: -1,
    title: doc.title || fileNode.title,
  };
  // Open headings with an ID, by level, for the nearest-node lookup.
  const stack: { level: number; id: string | null }[] = [];
  let ix = 0;
  const flush = () => {
    const body = blocksPlain(pending);
    if (current.headingIx >= 0 || body.trim() !== '' || current.title !== '') {
      out.push({ ...current, title: clean(current.title), body: clean(body) });
    }
    pending = [];
  };
  for (const b of doc.blocks) {
    if (b.t !== 'heading') {
      pending.push(b);
      continue;
    }
    flush();
    while (stack.length > 0 && (stack[stack.length - 1] as { level: number }).level >= b.level) {
      stack.pop();
    }
    stack.push({ level: b.level, id: b.id !== null && ids.has(b.id) ? b.id : null });
    const nearest = [...stack].reverse().find((s) => s.id !== null)?.id ?? fileNode.id;
    current = { fileId: fileNode.id, nodeId: nearest, headingIx: ix, title: b.text };
    ix += 1;
  }
  flush();
  return out;
}
