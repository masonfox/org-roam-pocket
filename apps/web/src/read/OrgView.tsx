import {
  DONE_KEYWORDS,
  inlineText,
  type Block,
  type Inline,
  type ListItem,
} from '@org-roam-pocket/org';
import { createContext, Fragment, useContext, type ReactNode } from 'react';
import { TagChip } from '../components/Chip';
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
  // file:, fuzzy, custom-id and other links are not followed in the MVP: shown as text.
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
                className="font-code text-[0.88em] whitespace-nowrap text-org-date"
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

const HEADING_TAGS = ['h2', 'h3', 'h4', 'h5', 'h6'] as const;
const HEADING_SIZES = ['text-[22px]', 'text-[19px]', 'text-[17px]', 'text-[17px]', 'text-[17px]'];

function Heading({ b }: { b: Extract<Block, { t: 'heading' }> }) {
  const idx = Math.min(b.level, HEADING_TAGS.length) - 1;
  const Tag = HEADING_TAGS[idx] ?? 'h6';
  const done = b.keyword !== null && DONE_KEYWORDS.has(b.keyword);
  return (
    <Tag
      id={b.anchor}
      data-level={b.level}
      className={`mt-8 mb-2 scroll-mt-20 font-reading leading-snug font-semibold ${HEADING_SIZES[idx]} ${
        done ? 'text-muted' : 'text-ink'
      }`}
    >
      {b.keyword && <TodoKeyword keyword={b.keyword} />}
      {b.priority && (
        <span className="mr-2 font-code text-[0.75em] text-org-meta">[#{b.priority}]</span>
      )}
      <OrgInline nodes={b.title} />
      {b.tags.length > 0 && (
        <span className="ml-2 inline-flex flex-wrap gap-1 align-middle">
          {b.tags.map((t) => (
            <TagChip key={t} tag={t} />
          ))}
        </span>
      )}
    </Tag>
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

/** `start`: the first number of an ordered list continued from an earlier part. */
export function OrgBlock({ b, start }: { b: Block; start?: number }): ReactNode {
  switch (b.t) {
    case 'heading':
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
        <pre className={PRE} data-lang={b.lang || undefined}>
          <code>{b.v}</code>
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

export function OrgBlocks({
  blocks,
  replace,
}: {
  blocks: readonly Block[];
  /** Blocks rendered differently by the note screen (a MOC's Notes list). */
  replace?: ReadonlyMap<Block, ReactNode>;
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

/** The heading text for the outline. */
export function headingText(b: Extract<Block, { t: 'heading' }>): string {
  return inlineText(b.title) || '(untitled heading)';
}
