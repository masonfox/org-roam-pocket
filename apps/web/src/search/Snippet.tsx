import type { SnippetSegment } from '../api/client';

/**
 * A full-text snippet from server segments: matched words in `<mark>`, the
 * rest as text. Built from data, never from HTML, so note text cannot inject
 * markup.
 */
export function Snippet({ segments }: { segments: readonly SnippetSegment[] }) {
  return (
    <span className="type-ui line-clamp-3 text-ink">
      {segments.map((s, i) =>
        s.mark ? (
          <mark
            key={i}
            className="bg-transparent font-semibold text-ink underline decoration-accent decoration-2 underline-offset-2"
          >
            {s.text}
          </mark>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </span>
  );
}
