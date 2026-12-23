import {
  DONE_KEYWORDS,
  inlineText,
  type Block,
  type Inline,
  type ListItem,
} from '@org-roam-pocket/org';
import { createContext, Fragment, useContext, useEffect, useState, type ReactNode } from 'react';
import { TagChip } from '../components/Chip';
import { highlight, runClass, type Run } from '../highlight/highlight';
import { EMPTY_LOOKUP, noteHref, type NoteLookup } from './lookup';

/**
 * Renders the org view tree (task 4.1). Read-only: no element here edits or
 * writes. Every construct the parser does not recognise reaches this file as a
 * `literal` block or as text, so it is shown as written.
 */

export interface LinkActions {
  /** A `roam:` link whose title matches no note was tapped (with the parsed link). */
  onMissingRoam: (title: string, link: Extract<Inline, { t: 'link' }>) => void;
  /** An `id:` link whose ID is not in the index was tapped. */
  onMissingId: (id: string) => void;
}

interface OrgContext extends LinkActions {
  lookup: NoteLookup;
}

const Ctx = createContext<OrgContext>({
  lookup: EMPTY_LOOKUP,
  onMissingRoam: () => undefined,
  onMissingId: () => undefined,
});

export function OrgProvider({
  lookup,
  actions,
  children,
}: {
  lookup: NoteLookup;
  actions: LinkActions;
  children: ReactNode;
}) {
  return <Ctx.Provider value={{ lookup, ...actions }}>{children}</Ctx.Provider>;
}

/** Inline links sit in running text: exempt from the 44px target rule (WCAG 2.5.8 "inline"). */
const INLINE_LINK = 'text-org-link underline decoration-1 underline-offset-2 hover:decoration-2';
const MISSING_LINK =
  'cursor-pointer border-0 bg-transparent p-0 font-[inherit] text-[length:inherit] text-muted underline decoration-dashed decoration-1 underline-offset-2';

const EXTERNAL = new Set(['http', 'https', 'mailto', 'ftp']);

/**
 * `tel:` is not a link type in a Doom session (org-element reads `[[tel:...]]`
 * as a `fuzzy` link), and `LINK_TYPES` mirrors that session so the index
 * agrees with Emacs. The picker writes `[[tel:...]]`, so the read view opens
 * it by its scheme instead, without changing how the link is classified.
 */
const TEL = /^tel:\S/iu;

function linkLabel(n: Extract<Inline, { t: 'link' }>): ReactNode {
  if (n.desc) return <OrgInline nodes={n.desc} />;
  if (n.linkType === 'roam') return n.target;
  if (n.linkType === 'id') return n.target;
  return n.raw.replace(/^\[\[|\]\]$/gu, '').replace(/^<|>$/gu, '');
}

function OrgLink({ n }: { n: Extract<Inline, { t: 'link' }> }) {
  const { lookup, onMissingRoam, onMissingId } = useContext(Ctx);
  const label = linkLabel(n);
  if (n.linkType === 'id' || n.linkType === 'roam') {
    const node = n.linkType === 'id' ? lookup.byId(n.target) : lookup.byTitle(n.target);
    if (node) {
      return (
        <a href={noteHref(node.id)} data-inline data-link="note" className={INLINE_LINK}>
          {label}
        </a>
      );
    }
    if (!lookup.available) {
      // The index has not been checked: an id link still opens its note (the
      // note screen reports a missing one); a roam link is shown as link text.
      return n.linkType === 'id' ? (
        <a href={noteHref(n.target)} data-inline data-link="note" className={INLINE_LINK}>
          {label}
        </a>
      ) : (
        <span data-link="unresolved" className="text-org-link">
          {label}
        </span>
      );
    }
    return (
      <button
        type="button"
        data-inline
        data-link="missing"
        className={MISSING_LINK}
        onClick={() => (n.linkType === 'roam' ? onMissingRoam(n.target, n) : onMissingId(n.target))}
      >
        {label}
        <span className="sr-only">
          {n.linkType === 'roam' ? " (doesn't exist yet)" : ' (note not found)'}
        </span>
      </button>
    );
  }
  if (EXTERNAL.has(n.linkType)) {
    const href = `${n.linkType}:${n.path}`;
    return (
      <a
        href={href}
        data-inline
        data-link="external"
        className={INLINE_LINK}
        {...(n.linkType === 'mailto' ? {} : { target: '_blank', rel: 'noopener noreferrer' })}
      >
        {label}
      </a>
    );
  }
  if (n.linkType === 'fuzzy' && TEL.test(n.path)) {
    return (
      <a href={n.path} data-inline data-link="external" className={INLINE_LINK}>
        {label}
      </a>
    );
  }
  // file:, other fuzzy, custom-id and other links are not followed in the MVP: shown as text.
  return (
    <span data-link="other" title={n.raw} className="text-org-link">
      {label}
    </span>
  );
}

export function OrgInline({ nodes }: { nodes: readonly Inline[] }) {
  return (
    <>
      {nodes.map((n, i) => {
        switch (n.t) {
          case 'text':
            return <Fragment key={i}>{n.v}</Fragment>;
          case 'bold':
            return (
              <strong key={i} className="font-semibold">
                <OrgInline nodes={n.c} />
              </strong>
            );
          case 'italic':
            return (
              <em key={i}>
                <OrgInline nodes={n.c} />
              </em>
            );
          case 'underline':
            return (
              <span key={i} className="underline">
                <OrgInline nodes={n.c} />
              </span>
            );
          case 'strike':
            return (
              <s key={i}>
                <OrgInline nodes={n.c} />
              </s>
            );
          case 'verbatim':
          case 'code':
            return (
              <code
                key={i}
                className="rounded-sm bg-sunken px-1 font-code text-[0.88em] text-ink"
                data-org={n.t}
              >
                {n.v}
              </code>
            );
          case 'timestamp':
            return (
              <time
                key={i}
                data-org="timestamp"
                className="font-code text-[0.88em] inline-block max-w-full text-org-date"
              >
                {n.v}
              </time>
            );
          case 'link':
            return <OrgLink key={i} n={n} />;
        }
      })}
    </>
  );
}

export function TodoKeyword({ keyword }: { keyword: string }) {
  const done = DONE_KEYWORDS.has(keyword);
  return (
    <span
      data-org={done ? 'done' : 'todo'}
      className={`mr-2 font-code text-[0.8em] font-semibold tracking-wide ${
        done ? 'text-org-done' : 'text-org-todo'
      }`}
    >
      {keyword}
    </span>
  );
}

type HeadingBlock = Extract<Block, { t: 'heading' }>;

/**
 * The heading element for a level (Mason, 2026-12-16): the page's h1 is the
 * note title, so `*` is h2, `**` h3, and `***` and deeper h4.
 */
export function headingTag(level: number): 'h2' | 'h3' | 'h4' {
  return HEADING_TAGS[Math.min(Math.max(level, 1), 3) - 1] as 'h2' | 'h3' | 'h4';
}
const HEADING_TAGS = ['h2', 'h3', 'h4'] as const;

/**
 * A heading: its stars in the margin (hidden from screen readers), keyword,
 * priority, text and tags. Sizes, space and indent come from the org tokens
 * (`.org-heading` in app.css). `end` (Today's pencil) follows the heading,
 * outside it, so it is not part of the heading's name.
 */
function Heading({ b, end }: { b: HeadingBlock; end?: ReactNode }) {
  const Tag = HEADING_TAGS[Math.min(Math.max(b.level, 1), 3) - 1] ?? 'h4';
  const done = b.keyword !== null && DONE_KEYWORDS.has(b.keyword);
  const heading = (
    <Tag id={b.anchor} className={`org-heading ${done ? 'text-muted' : 'text-ink'}`}>
      <span aria-hidden="true" className="org-stars" data-org="stars">
        {'*'.repeat(b.level)}
      </span>
      {b.keyword && <TodoKeyword keyword={b.keyword} />}
      {b.priority && (
        <span className="mr-2 font-code text-[0.75em] text-org-meta">[#{b.priority}]</span>
      )}
      <OrgInline nodes={b.title} />
      {b.tags.length > 0 && (
        <span className="ml-2 inline-flex flex-wrap gap-1 align-baseline">
          {b.tags.map((t) => (
            <TagChip key={t} tag={t} />
          ))}
        </span>
      )}
    </Tag>
  );
  if (end === undefined || end === null) return heading;
  // The heading flows inline and the controls follow its last word on the
  // same line: a word joiner (U+2060) forbids a line break before them.
  return (
    <div className="org-heading-row" data-heading-row>
      {heading}
      {'\u2060'}
      <span className="org-heading-tools" data-heading-tools data-overlap-ok>
        {end}
      </span>
    </div>
  );
}

function Checkbox({ state }: { state: string }) {
  const label = state === 'X' ? 'done' : state === '-' ? 'partly done' : 'not done';
  return (
    <span
      role="img"
      aria-label={label}
      data-checkbox={state === ' ' ? 'open' : state === 'X' ? 'done' : 'partial'}
      className={`mt-[0.3em] inline-flex size-[1.05em] shrink-0 items-center justify-center rounded-sm border border-solid font-code text-[0.75em] leading-none ${
        state === ' ' ? 'border-muted text-muted' : 'border-org-done bg-sunken text-org-done'
      }`}
    >
      {state === 'X' ? '✓' : state === '-' ? '–' : ''}
    </span>
  );
}

function Item({ item, ordered }: { item: ListItem; ordered: boolean }) {
  const done = item.checkbox === 'X';
  return (
    <li className={`my-1 ${item.checkbox !== null ? 'list-none' : ''} ${ordered ? 'pl-1' : ''}`}>
      <div className={item.checkbox !== null ? '-ml-5 flex gap-2' : ''}>
        {item.checkbox !== null && <Checkbox state={item.checkbox} />}
        <div className={`min-w-0 ${done ? 'text-muted line-through decoration-1' : ''}`}>
          {item.term && (
            <strong className="font-semibold">
              <OrgInline nodes={item.term} />
              {' — '}
            </strong>
          )}
          <OrgInline nodes={item.c} />
        </div>
      </div>
      {item.children.length > 0 && <OrgBlocks blocks={item.children} />}
    </li>
  );
}

function Table({ b }: { b: Extract<Block, { t: 'table' }> }) {
  const ruleAt = b.rows.indexOf('rule');
  const rows = b.rows.filter((r): r is Inline[][] => r !== 'rule');
  const headCount = ruleAt > 0 ? b.rows.slice(0, ruleAt).filter((r) => r !== 'rule').length : 0;
  const head = rows.slice(0, headCount);
  const body = rows.slice(headCount);
  const cell = 'border-0 border-b border-solid border-border px-3 py-1.5 text-left align-top';
  return (
    <div className="my-4 overflow-x-auto">
      <table className="w-full border-collapse type-ui">
        {head.length > 0 && (
          <thead>
            {head.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <th key={j} className={`${cell} font-semibold text-muted`}>
                    <OrgInline nodes={c} />
                  </th>
                ))}
              </tr>
            ))}
          </thead>
        )}
        <tbody>
          {body.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={cell}>
                  <OrgInline nodes={c} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const PRE = 'my-4 overflow-x-auto rounded-md bg-sunken p-3 type-code whitespace-pre text-ink';

/**
 * A source block's body: plain text first (first paint, copy and selection
 * never change), upgraded to token spans once the language loads. Unknown
 * languages, oversized blocks and load failures stay plain.
 */
function SrcCode({ code, lang }: { code: string; lang: string | undefined }): ReactNode {
  const [done, setDone] = useState<{ code: string; runs: Run[] } | null>(null);
  useEffect(() => {
    let live = true;
    void highlight(code, lang).then((runs) => {
      if (live && runs) setDone({ code, runs });
    });
    return () => {
      live = false;
    };
  }, [code, lang]);
  if (!done || done.code !== code) return <code>{code}</code>;
  return (
    <code>
      {done.runs.map((r, i) =>
        r.token ? (
          <span key={i} className={runClass(r.token)}>
            {r.text}
          </span>
        ) : (
          r.text
        ),
      )}
    </code>
  );
}

/** `start`: the first number of an ordered list continued from an earlier part. */
export function OrgBlock({ b, start }: { b: Block; start?: number }): ReactNode {
  switch (b.t) {
    case 'heading':
      // Headings are normally rendered by their section (OrgBlocks).
      return <Heading b={b} />;
    case 'paragraph':
      return (
        <p className="my-3">
          <OrgInline nodes={b.c} />
        </p>
      );
    case 'list': {
      const Tag = b.ordered ? 'ol' : 'ul';
      return (
        <Tag
          start={b.ordered && start !== undefined && start !== 1 ? start : undefined}
          className={`my-3 pl-6 ${b.ordered ? 'list-decimal' : 'list-disc'}`}
        >
          {b.items.map((it, i) => (
            <Item key={i} item={it} ordered={b.ordered} />
          ))}
        </Tag>
      );
    }
    case 'table':
      return <Table b={b} />;
    case 'quote':
      return (
        <blockquote className="my-4 ml-0 border-0 border-l-4 border-solid border-border pl-4 text-muted italic">
          <OrgBlocks blocks={b.c} />
        </blockquote>
      );
    case 'center':
      return (
        <div className="my-4 text-center">
          <OrgBlocks blocks={b.c} />
        </div>
      );
    case 'special':
      return (
        <div
          data-org-block={b.name}
          className="my-4 rounded-md border border-solid border-border px-4"
        >
          <OrgBlocks blocks={b.c} />
        </div>
      );
    case 'verse':
      return (
        <p className="my-4 pl-4 italic">
          {b.lines.map((l, i) => (
            <Fragment key={i}>
              {i > 0 && <br />}
              <OrgInline nodes={l} />
            </Fragment>
          ))}
        </p>
      );
    case 'src':
      return (
        // Focusable so a long line that scrolls sideways can be scrolled by
        // keyboard (axe scrollable-region-focusable); a group names it.
        <pre
          className={PRE}
          data-lang={b.lang || undefined}
          tabIndex={0}
          role="group"
          aria-label={b.lang ? `${b.lang} source` : 'Source'}
        >
          <SrcCode code={b.v} lang={b.lang} />
        </pre>
      );
    case 'example':
    case 'export':
    case 'fixed':
      return (
        <pre className={PRE} data-org={b.t}>
          {b.v}
        </pre>
      );
    case 'comment':
      // Hidden in Read, as org export hides them (review decision 5); Edit shows them.
      return null;
    case 'comment-block':
      return (
        <pre
          data-org={b.t}
          className="my-3 overflow-x-auto type-code whitespace-pre-wrap text-org-meta"
        >
          {b.v}
        </pre>
      );
    case 'planning':
      return (
        <p className="-mt-1 mb-3 flex flex-wrap gap-x-4 type-ui" data-org="planning">
          {b.items.map((p, i) => (
            <span key={i}>
              <span className="mr-1.5 font-code text-[0.8em] text-org-meta">{p.keyword}:</span>
              <OrgInline nodes={p.ts} />
            </span>
          ))}
        </p>
      );
    case 'drawer':
      return (
        <details className="my-3 type-ui text-org-meta" data-org="drawer">
          <summary className="min-h-11 cursor-pointer content-center font-code text-[0.88em]">
            :{b.name}:
          </summary>
          <pre className={PRE}>{b.v}</pre>
        </details>
      );
    case 'keyword':
      return (
        <p className="my-2 font-code text-[0.88em] text-org-meta" data-org="keyword">
          #+{b.key}: <OrgInline nodes={b.value} />
        </p>
      );
    case 'rule':
      return <hr className="my-6 border-0 border-t border-solid border-border" />;
    case 'literal':
      return (
        <pre
          data-org="literal"
          className="my-3 overflow-x-auto type-code whitespace-pre-wrap text-ink"
        >
          {b.v}
        </pre>
      );
  }
}

/** What a screen adds to the sections it renders (Today: pencils, fields, add buttons). */
export interface SectionHooks {
  /** After the heading's text and tags, outside the heading (Today's pencil). */
  headingEnd?: (b: HeadingBlock) => ReactNode;
  /** Shown instead of the heading and its own blocks (an open section field), or null. */
  replaceOwn?: (b: HeadingBlock) => ReactNode;
  /** After the section's last child (Today's "Add under" for a top-level topic). */
  sectionEnd?: (b: HeadingBlock) => ReactNode;
  /**
   * A section's React key (default: where its heading starts). Move mode
   * names each section by where it started, so reordering moves the element
   * instead of rebuilding it.
   */
  sectionKey?: (b: HeadingBlock) => string;
  /** Data attributes for the section element. */
  sectionData?: (b: HeadingBlock) => Record<`data-${string}`, string | number>;
}

interface OutlineNode {
  b: HeadingBlock;
  own: Block[];
  children: OutlineNode[];
}

/**
 * The org tree (Mason, 2026-12-16): each heading with its own blocks and its
 * child headings, a child being any later heading of a deeper level before
 * the next heading of the same or a higher level. Blocks before the first
 * heading come first.
 */
export function outlineOf(blocks: readonly Block[]): { before: Block[]; sections: OutlineNode[] } {
  const before: Block[] = [];
  const sections: OutlineNode[] = [];
  const stack: OutlineNode[] = [];
  for (const b of blocks) {
    if (b.t !== 'heading') {
      (stack.at(-1)?.own ?? before).push(b);
      continue;
    }
    while (stack.length > 0 && (stack.at(-1) as OutlineNode).b.level >= b.level) stack.pop();
    const node: OutlineNode = { b, own: [], children: [] };
    (stack.at(-1)?.children ?? sections).push(node);
    stack.push(node);
  }
  return { before, sections };
}

function FlatBlocks({
  blocks,
  replace,
}: {
  blocks: readonly Block[];
  replace?: ReadonlyMap<Block, ReactNode> | undefined;
}) {
  return (
    <>
      {blocks.map((b) => (
        <Fragment key={`${b.from}-${b.t}`}>
          {replace?.has(b) ? replace.get(b) : <OrgBlock b={b} />}
        </Fragment>
      ))}
    </>
  );
}

function OrgSection({
  node,
  replace,
  hooks,
}: {
  node: OutlineNode;
  replace?: ReadonlyMap<Block, ReactNode> | undefined;
  hooks?: SectionHooks | undefined;
}) {
  const { b } = node;
  const instead = hooks?.replaceOwn?.(b) ?? null;
  return (
    <section className="org-section" data-level={b.level} {...hooks?.sectionData?.(b)}>
      {instead ?? (
        <>
          {replace?.has(b) ? replace.get(b) : <Heading b={b} end={hooks?.headingEnd?.(b)} />}
          <FlatBlocks blocks={node.own} replace={replace} />
        </>
      )}
      {node.children.map((c) => (
        <OrgSection
          key={hooks?.sectionKey?.(c.b) ?? `${c.b.from}`}
          node={c}
          replace={replace}
          hooks={hooks}
        />
      ))}
      {hooks?.sectionEnd?.(b)}
    </section>
  );
}

/**
 * Blocks as the read view shows them: headings as nested sections
 * (`<section data-level="N">`, N the number of stars), so each level's indent
 * comes from the nesting.
 */
export function OrgBlocks({
  blocks,
  replace,
  hooks,
}: {
  blocks: readonly Block[];
  /** Blocks rendered differently by the note screen (a MOC's Notes list). */
  replace?: ReadonlyMap<Block, ReactNode>;
  hooks?: SectionHooks;
}) {
  const { before, sections } = outlineOf(blocks);
  return (
    <>
      <FlatBlocks blocks={before} replace={replace} />
      {sections.map((n) => (
        <OrgSection
          key={hooks?.sectionKey?.(n.b) ?? `${n.b.from}`}
          node={n}
          replace={replace}
          hooks={hooks}
        />
      ))}
    </>
  );
}

/** The heading text for the outline. */
export function headingText(b: Extract<Block, { t: 'heading' }>): string {
  return inlineText(b.title) || '(untitled heading)';
}
