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
 * and regular expressions are not checked.
 * CSS (with @eslint/css): hex colors and color functions in values, and any
 * literal inside unparsed text such as custom property values or `@apply`
 * preludes. ID selectors (`#main`) are not colors and are not reported.
 *
 * Named colors (`red`) and keywords (`transparent`, `currentColor`) are not
 * reported; the Tailwind theme block removes the default palette, so
 * `text-red-500`-style utilities do not exist either.
 */

// Both sides allow `_`, Tailwind's space in arbitrary values: `shadow-[0_0_0_#fff]`,
// `shadow-[#fff_0_0_0]`.
const HEX =
  /(?<![A-Za-z0-9&#$-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![A-Za-z0-9-])/g;
const FUNCTIONS = ['rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'color'];
const FUNCTION_RE = new RegExp(`(?<![\\w-])(?:${FUNCTIONS.join('|')})\\(`, 'gi');

/** Every color literal in `text`, as `{ index, literal }`. */
export function findColorLiterals(text) {
  const out = [];
  for (const re of [HEX, FUNCTION_RE]) {
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      out.push({ index: m.index, literal: m[0] });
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
     * Scan a string's cooked value too, so escapes such as '\x23fff' do not
     * hide a literal. Literals the raw text already reported are not reported
     * twice; the rest are reported at the node.
     */
    function scanCooked(node, cooked) {
      if (typeof cooked !== 'string') return;
      const seen = new Map();
      for (const { literal } of findColorLiterals(sourceCode.getText(node))) {
        const key = literal.toLowerCase();
        seen.set(key, (seen.get(key) ?? 0) + 1);
      }
      for (const { literal } of findColorLiterals(cooked)) {
        const key = literal.toLowerCase();
        const left = seen.get(key) ?? 0;
        if (left > 0) {
          seen.set(key, left - 1);
          continue;
        }
        context.report({
          node,
          messageId: 'literal',
          data: { literal: literal.endsWith('(') ? `${literal})` : literal },
        });
      }
    }

    return {
      // JavaScript / TypeScript
      Literal(node) {
        if (typeof node.value !== 'string') return;
        scanSource(node);
        scanCooked(node, node.value);
      },
      TemplateElement(node) {
        scanSource(node);
        scanCooked(node, node.value?.cooked);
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
