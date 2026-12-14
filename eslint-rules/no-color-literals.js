/**
 * local/no-color-literals (task 3.4; theming spec, "No literal colors").
 *
 * Colors come from apps/web/src/styles/tokens.css only. Everywhere else this
 * rule reports color literals:
 *   - hex colors: #rgb, #rgba, #rrggbb, #rrggbbaa
 *   - color functions: rgb(), rgba(), hsl(), hsla(), hwb(), lab(), lch(),
 *     oklab(), oklch(), color()
 *
 * JavaScript and TypeScript: string literals, template literal text and JSX
 * text (so `bg-[#fff]` or `style={{ color: 'rgb(0 0 0)' }}` fail). Comments
 * and regular expressions are not checked, nor are fragment-only JSX `href`
 * values (`href="#add"`).
 * CSS (with @eslint/css): hex colors and color functions in values, and any
 * literal inside unparsed text such as custom property values or `@apply`
 * preludes. ID selectors (`#main`) are not colors and are not reported.
 *
 * Named colors (`red`) and keywords (`transparent`, `currentColor`) are not
 * reported; the Tailwind theme block removes the default palette, so
 * `text-red-500`-style utilities do not exist either.
 */

// A hex color is not part of a longer word: `#abc_section` is not a color.
const HEX = /(?<![\w&#$-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g;
const FUNCTIONS = ['rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'color'];
const FUNCTION_RE = new RegExp(`(?<![\\w-])(?:${FUNCTIONS.join('|')})\\(`, 'gi');

/**
 * Inside a Tailwind arbitrary value (`[...]`) an underscore stands for a space:
 * `shadow-[0_0_0_#fff]`. Returns `text` with those underscores replaced by
 * spaces, so indices are unchanged.
 */
function arbitraryValuesSpaced(text) {
  return text.replace(/\[[^\]]*\]/g, (segment) => segment.replaceAll('_', ' '));
}

/** Every color literal in `text`, as `{ index, literal }`. */
export function findColorLiterals(text) {
  const out = [];
  const scanned = arbitraryValuesSpaced(text);
  for (const re of [HEX, FUNCTION_RE]) {
    re.lastIndex = 0;
    for (let m = re.exec(scanned); m; m = re.exec(scanned)) {
      out.push({ index: m.index, literal: text.slice(m.index, m.index + m[0].length) });
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

const MESSAGE =
  "Color literal '{{literal}}' outside the token file: use a token (a Tailwind token utility or var(--name) from styles/tokens.css).";

/** @type {import('eslint').Rule.RuleModule} */
export const noColorLiterals = {
  meta: {
    type: 'problem',
    docs: { description: 'Disallow color literals outside the design token file' },
    schema: [],
    messages: { literal: MESSAGE },
  },
  create(context) {
    const { sourceCode } = context;

    /** Report each literal found in `text`, which starts at `offset` in the file. */
    function scan(text, offset, node) {
      for (const { index, literal } of findColorLiterals(text)) {
        const start = offset === undefined ? undefined : sourceCode.getLocFromIndex(offset + index);
        const end =
          offset === undefined
            ? undefined
            : sourceCode.getLocFromIndex(offset + index + literal.length);
        context.report({
          node,
          ...(start && end ? { loc: { start, end } } : {}),
          messageId: 'literal',
          data: { literal: literal.endsWith('(') ? `${literal})` : literal },
        });
      }
    }

    /** Offset of a node's start, for JS (`range`) and CSS (`loc.start.offset`) nodes. */
    function startOf(node) {
      if (Array.isArray(node.range)) return node.range[0];
      return node.loc?.start?.offset;
    }

    /** Scan a node using its exact source text, so reported columns are exact. */
    function scanSource(node) {
      const start = startOf(node);
      const text = sourceCode.getText(node);
      scan(text, start, node);
    }

    /**
     * Scan a string by its runtime (cooked) value, so escapes such as '\x23fff'
     * neither hide a literal nor invent one. When the source contents equal the
     * cooked value, the source is scanned instead, for exact columns; otherwise
     * the cooked value is scanned and reported at the node.
     */
    function scanString(node, rawContents, cooked) {
      if (typeof cooked !== 'string' || rawContents === cooked) {
        scanSource(node);
        return;
      }
      scan(cooked, undefined, node);
    }

    /**
     * A tagged template's tag may read the raw text (`String.raw`) or the
     * cooked value, so both are scanned: the source at exact columns, then any
     * literal found only in the cooked value, at the node. Each distinct
     * literal is reported once.
     */
    function scanTagged(node) {
      const cooked = node.value?.cooked;
      if (typeof cooked !== 'string' || node.value?.raw === cooked) {
        scanSource(node);
        return;
      }
      const seen = new Set(
        findColorLiterals(sourceCode.getText(node)).map((m) => m.literal.toLowerCase()),
      );
      scanSource(node);
      for (const { literal } of findColorLiterals(cooked)) {
        const key = literal.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        context.report({
          node,
          messageId: 'literal',
          data: { literal: literal.endsWith('(') ? `${literal})` : literal },
        });
      }
    }

    /**
     * A fragment-only JSX link is not a color: `href="#add"`, `href={'#add'}`
     * or `href={\`#add\`}` (an untagged template with no expressions). `value`
     * is the (cooked) string; `expr` is the attribute's value node.
     */
    function isFragmentHref(expr, value) {
      let attr = expr.parent;
      if (attr?.type === 'JSXExpressionContainer') attr = attr.parent;
      return (
        attr?.type === 'JSXAttribute' &&
        attr.name?.type === 'JSXIdentifier' &&
        attr.name.name === 'href' &&
        typeof value === 'string' &&
        /^#\S*$/.test(value)
      );
    }

    return {
      // JavaScript / TypeScript
      Literal(node) {
        if (typeof node.value !== 'string') return;
        if (isFragmentHref(node, node.value)) return;
        scanString(node, sourceCode.getText(node).slice(1, -1), node.value);
      },
      TemplateElement(node) {
        const template = node.parent;
        if (
          template?.type === 'TemplateLiteral' &&
          template.expressions.length === 0 &&
          isFragmentHref(template, node.value?.cooked)
        ) {
          return;
        }
        if (
          template?.parent?.type === 'TaggedTemplateExpression' &&
          template.parent.quasi === template
        ) {
          scanTagged(node);
          return;
        }
        scanString(node, node.value?.raw, node.value?.cooked);
      },
      JSXText(node) {
        scanSource(node);
      },
      // CSS (@eslint/css, CSSTree node types)
      Hash(node) {
        // In values CSSTree parses a hex color as Hash (ID selectors are IdSelector).
        scanSource(node);
      },
      Function(node) {
        if (FUNCTIONS.includes(String(node.name).toLowerCase())) {
          context.report({ node, messageId: 'literal', data: { literal: `${node.name}()` } });
        }
      },
      Raw(node) {
        scanSource(node);
      },
    };
  },
};

export default {
  meta: { name: 'local' },
  rules: { 'no-color-literals': noColorLiterals },
};
