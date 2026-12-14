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
 * Index of the `]` that closes the `[` at `start`, counting nested brackets
 * and ignoring brackets inside quotes (a backslash escapes the next character
 * there); -1 when there is none.
 */
function closingBracket(text, start) {
  let depth = 0;
  let quote = null;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === '[') {
      depth += 1;
    } else if (ch === ']') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Whether the last variant segment of a class token (the text after its last
 * top-level `:`) carries a Tailwind arbitrary value in the bracket at `open`:
 *   (a) the segment starts with that `[` and its contents start with a CSS
 *       property name, optionally `-`-prefixed (letters, digits, `-`), and a
 *       `:`: `[--tone2:0_#fff]`; or
 *   (b) the segment is a utility name (letters, digits, `-`, `/`, `.`) ending
 *       in `-` with at least one letter, directly followed by that `[`:
 *       `shadow-[...]`, not a bare `-[...]`.
 */
function lastSegmentIsArbitrary(text, segmentStart, open) {
  if (open === segmentStart) return /^\[-*[A-Za-z0-9][A-Za-z0-9-]*:/.test(text.slice(open));
  return /^[A-Za-z0-9/.-]*[A-Za-z][A-Za-z0-9/.-]*-$/.test(text.slice(segmentStart, open));
}

/**
 * Index of the `)` that closes the `(` at `open` (balanced, quote-aware; a
 * backslash escapes the next character, in or out of quotes, as in
 * `url(/a\\(.svg)`); -1 when there is none.
 */
function closingParen(text, open, limit) {
  let depth = 0;
  let quote = null;
  for (let i = open; i < limit; i++) {
    const ch = text[i];
    if (ch === '\\') {
      i += 1;
    } else if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Decodes one arbitrary value, the bracket `open`..`close`, into `out`:
 * underscores outside quotes become spaces, and the contents of `url(...)`,
 * quoted or not, are a path, not CSS: they are blanked out, so they are
 * neither decoded nor scanned for colors. `url(` is recognised after a
 * separator in the decoded text (the value's start, `:`, a space or decoded
 * underscore, a comma or `(`), as in `#fff_url(/a_#abc.svg)`.
 */
function decodeArbitraryValue(text, out, open, close) {
  let quote = null;
  for (let k = open; k < close; k++) {
    const ch = text[k];
    if (quote) {
      if (ch === '\\') k += 1;
      else if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (/^url\(/i.test(text.slice(k, k + 4)) && /[\s,(:[]/.test(out[k - 1] ?? ' ')) {
      const end = closingParen(text, k + 3, close);
      if (end < 0) break;
      for (let m = k + 4; m < end; m++) out[m] = ' ';
      k = end;
    } else if (ch === '_') {
      out[k] = ' ';
    }
  }
}

/**
 * Blanks out, in `out`, every ID selector (`#` and the name after it) outside
 * quotes in the bracket `open`..`close`, so a selector variant such as
 * `[&>#abc_section]` is not scanned for colors.
 */
function blankIdSelectors(text, out, open, close) {
  let quote = null;
  for (let k = open + 1; k < close; k++) {
    const ch = text[k];
    if (quote) {
      if (ch === '\\') k += 1;
      else if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === '\\') {
      k += 1;
    } else if (ch === '#') {
      let m = k + 1;
      while (m < close && /[\w-]/.test(text[m])) m += 1;
      for (let n = k; n < m; n++) out[n] = ' ';
      k = m - 1;
    }
  }
}

/**
 * Inside a Tailwind arbitrary value an underscore stands for a space:
 * `shadow-[0_0_0_#fff]`. Returns `text` with those underscores decoded, so
 * indices are unchanged. The text is split into class-like tokens (at
 * whitespace, quotes and backticks outside brackets), each token into variant
 * segments at top-level `:`. The last segment's bracket is decoded when it
 * carries an arbitrary value (see lastSegmentIsArbitrary). Each variant
 * segment (one followed by a top-level `:`) is judged on its own, whatever the
 * last segment is: its bracket is decoded when it is an arbitrary variant
 * (`[&>p]`, `[@media...]`, `[:hover]`) or follows a variant name ending in
 * `-` (`has-[...]`, `supports-[color:_#abc]:block`); in a selector variant
 * (neither a declaration, an at-rule nor a `supports-` feature query) ID
 * selectors are blanked out first,
 * so `[&>#abc_section]:block` reports nothing. Other bracketed text
 * (`items [#abc_section]`) is left alone.
 */
function arbitraryValuesSpaced(text) {
  const out = text.split('');
  const boundary = /[\s'"`]/;
  let i = 0;
  while (i < text.length) {
    if (boundary.test(text[i])) {
      i += 1;
      continue;
    }
    const start = i;
    const brackets = [];
    const colons = [];
    while (i < text.length && !boundary.test(text[i])) {
      if (text[i] === '[') {
        const close = closingBracket(text, i);
        if (close >= 0) {
          brackets.push([i, close]);
          i = close + 1;
          continue;
        }
      }
      if (text[i] === ':') colons.push(i);
      i += 1;
    }
    const segmentStart = colons.length ? colons[colons.length - 1] + 1 : start;
    // Variant brackets, each judged within its own segment.
    for (const [open, close] of brackets) {
      if (open >= segmentStart) continue;
      const before = colons.filter((c) => c < open);
      const variantStart = before.length ? before[before.length - 1] + 1 : start;
      const arbitraryVariant = open === variantStart && /^\[[&@:]/.test(text.slice(open));
      const namedVariant = /^[A-Za-z0-9/.-]*[A-Za-z][A-Za-z0-9/.-]*-$/.test(
        text.slice(variantStart, open),
      );
      if (!arbitraryVariant && !namedVariant) continue;
      // A selector variant (`[&>#abc_section]`, `has-[#abc]`) names IDs, not
      // colors; a declaration (`supports-[color:_#abc]`), an at-rule
      // (`[@supports(...)]`) or any supports feature query
      // (`supports-[(color:_#abc)_and_(display:_grid)]`) may carry a color.
      const declaration = /^\[-*[A-Za-z0-9][A-Za-z0-9-]*:/.test(text.slice(open));
      const atRule = text[open + 1] === '@';
      const featureQuery = text.slice(variantStart, open).endsWith('supports-');
      if (!declaration && !atRule && !featureQuery) blankIdSelectors(text, out, open, close);
      decodeArbitraryValue(text, out, open, close);
    }
    const own = brackets.find(([open]) => open >= segmentStart);
    if (own && lastSegmentIsArbitrary(text, segmentStart, own[0])) {
      decodeArbitraryValue(text, out, own[0], own[1]);
    }
  }
  return out.join('');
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

    /** A definition that binds a value (not a type-only import, alias or interface). */
    function isValueDefinition(def) {
      if (def.type === 'Type') return false;
      if (def.type === 'ImportBinding') {
        return def.parent?.importKind !== 'type' && def.node?.importKind !== 'type';
      }
      return true;
    }

    /**
     * Whether `tag` is the built-in String.raw: `String.raw` or
     * `String['raw']` where `String` is not a local variable (a parameter,
     * import or declaration named String shadows the built-in).
     */
    function isBuiltinStringRaw(tag) {
      if (tag?.type !== 'MemberExpression') return false;
      if (tag.object?.type !== 'Identifier' || tag.object.name !== 'String') return false;
      const key = tag.computed
        ? tag.property?.type === 'Literal' && tag.property.value === 'raw'
        : tag.property?.type === 'Identifier' && tag.property.name === 'raw';
      if (!key) return false;
      for (let scope = sourceCode.getScope(tag); scope; scope = scope.upper) {
        const variable = scope.set.get('String');
        if (!variable) continue;
        // The built-in global has no definitions. A type-only binding
        // (`import type { String }`, `import { type String }`, a type alias or
        // an interface) does not shadow the value String; typescript-eslint
        // still marks a type-only import as a value variable, so judge the
        // definitions themselves.
        if (variable.defs.length === 0) return true;
        if (variable.isValueVariable === false || !variable.defs.some(isValueDefinition)) continue;
        return false;
      }
      return true;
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
          // The built-in String.raw reads only the raw text; other tags may read
          // either.
          if (isBuiltinStringRaw(template.parent.tag)) scanSource(node);
          else scanTagged(node);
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
