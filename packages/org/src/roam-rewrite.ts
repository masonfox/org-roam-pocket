/**
 * Task 8.4: turning one tapped `roam:` link into an `id:` link once its note
 * exists (read-view "Missing roam link", "Create from a missing link").
 *
 * The read view renders the note from {@link parseOrgDocument}; every `roam:`
 * link it renders is a "site", numbered in render order ({@link roamLinkSites}).
 * The client sends the tapped site's number and its text as written; the API
 * parses the same text the same way, so both mean the same link.
 *
 * Only the tapped link's bytes change. The new link is written as org-roam's
 * `org-roam-link-replace-at-point` writes it: `(org-link-make-string (concat
 * "id:" id) (or desc path))`, where `desc` is the buffer text between the
 * description's brackets: so the description keeps its bytes, line breaks
 * and indentation included (only its ends are trimmed, as
 * `org-link-make-string` trims them), and a link without one gets its
 * `roam:` path as description.
 */
import { orgIdLink } from './link-make';
import { BRACKET_SRC } from './links';
import { parseOrgDocument, type Block, type Inline, type OrgDoc } from './render';

type LinkNode = Extract<Inline, { t: 'link' }>;

export interface RoamLinkSite {
  /** The parsed link (the object the read view renders). */
  link: LinkNode;
  /** The top-level block holding it (top-level blocks partition the source lines). */
  top: Block;
}

function inlineLinks(nodes: readonly Inline[], out: LinkNode[]): void {
  for (const n of nodes) {
    if (n.t === 'link') out.push(n);
    else if (n.t === 'bold' || n.t === 'italic' || n.t === 'underline' || n.t === 'strike')
      inlineLinks(n.c, out);
  }
}

/** Links of a block in render order (the order `OrgView` renders them in). */
function blockLinks(b: Block, out: LinkNode[]): void {
  switch (b.t) {
    case 'heading':
      inlineLinks(b.title, out);
      return;
    case 'paragraph':
      inlineLinks(b.c, out);
      return;
    case 'list':
      for (const it of b.items) {
        if (it.term) inlineLinks(it.term, out);
        inlineLinks(it.c, out);
        for (const c of it.children) blockLinks(c, out);
      }
      return;
    case 'table':
      for (const row of b.rows) if (row !== 'rule') for (const cell of row) inlineLinks(cell, out);
      return;
    case 'quote':
    case 'center':
    case 'special':
      for (const c of b.c) blockLinks(c, out);
      return;
    case 'verse':
      for (const l of b.lines) inlineLinks(l, out);
      return;
    case 'planning':
      for (const p of b.items) inlineLinks(p.ts, out);
      return;
    case 'keyword':
      inlineLinks(b.value, out);
      return;
    // Shown as written: no links are rendered in these.
    case 'src':
    case 'example':
    case 'export':
    case 'comment-block':
    case 'fixed':
    case 'comment':
    case 'drawer':
    case 'rule':
    case 'literal':
      return;
    default: {
      // A new block type must say here whether it renders links.
      const unknown: never = b;
      return unknown;
    }
  }
}

/** Every `roam:` link the read view renders in the body, in render order. */
export function roamLinkSites(doc: OrgDoc): RoamLinkSite[] {
  const out: RoamLinkSite[] = [];
  for (const top of doc.blocks) {
    const links: LinkNode[] = [];
    blockLinks(top, links);
    for (const link of links) if (link.linkType === 'roam') out.push({ link, top });
  }
  return out;
}

/** UTF-16 offsets of the start of each line, as `parseOrgDocument` splits lines. */
function lineStarts(text: string): number[] {
  const starts = [0];
  const re = /\r\n|\r|\n/gu;
  for (let m = re.exec(text); m; m = re.exec(text)) starts.push(m.index + m[0].length);
  return starts;
}

/**
 * A pattern for the source bytes of a link whose parsed text is `raw`: the
 * parser joins a paragraph's or list item's lines with `\n` and drops the
 * item's indentation, so each `\n` of `raw` stands for any line break and
 * the indentation after it.
 */
function sourcePattern(raw: string): RegExp {
  const parts = raw.split('\n').map((p) => p.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'));
  return new RegExp(parts.join(String.raw`(?:\r\n|\r|\n)[ \t]*`), 'gu');
}

/**
 * Where site `ordinal` is in `text`: the range of its bytes, or null when the
 * site does not exist, is not the link `raw`, or cannot be told apart (the
 * same link text also sits in that block where it is not rendered as a link,
 * such as inside verbatim text). A link across lines is found through CRLF
 * line breaks and list indentation.
 */
export function locateRoamLink(
  text: string,
  ordinal: number,
  raw: string,
): { from: number; to: number; site: RoamLinkSite } | null {
  const sites = roamLinkSites(parseOrgDocument(text));
  const site = sites[ordinal];
  if (!site || site.link.raw !== raw) return null;
  // The same link text in the same top-level block, as rendered and as written.
  const siblings = sites.filter((s) => s.top === site.top && s.link.raw === raw);
  const nth = siblings.indexOf(site);
  const starts = lineStarts(text);
  const from = starts[site.top.from] ?? text.length;
  const to = starts[site.top.to] ?? text.length;
  const found: { from: number; to: number }[] = [];
  const re = sourcePattern(raw);
  re.lastIndex = from;
  for (let m = re.exec(text); m && m.index + m[0].length <= to; m = re.exec(text)) {
    found.push({ from: m.index, to: m.index + m[0].length });
  }
  if (found.length !== siblings.length) return null;
  const at = found[nth] as { from: number; to: number };
  return { ...at, site };
}

const WHOLE_LINK = new RegExp(`^(?:${BRACKET_SRC})$`, 'u');

/**
 * The `id:` link that replaces a `roam:` link, as org-roam writes it;
 * `source` is the link's bytes in the file (the description is taken from
 * them, as Emacs takes it from the buffer).
 */
export function roamReplacement(link: LinkNode, id: string, source: string): string {
  const desc = link.desc !== null ? WHOLE_LINK.exec(source)?.[2] : undefined;
  return orgIdLink({ id, description: desc ?? link.target }, { verbatim: true });
}

/**
 * `text` with site `ordinal` (written `raw`) replaced by an id link to `id`;
 * null when that link cannot be found exactly (see {@link locateRoamLink}).
 * Every other byte is unchanged.
 */
export function rewriteRoamLink(
  text: string,
  ordinal: number,
  raw: string,
  id: string,
): string | null {
  const at = locateRoamLink(text, ordinal, raw);
  if (!at) return null;
  const source = text.slice(at.from, at.to);
  return text.slice(0, at.from) + roamReplacement(at.site.link, id, source) + text.slice(at.to);
}
