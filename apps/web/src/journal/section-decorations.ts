/**
 * The section field's heading line, dressed as the read view's heading: its
 * stars hang in the margin and the line takes the heading's type (classes in
 * app.css). Decorations only: the text is the section's raw org text.
 */
import { RangeSetBuilder } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';

const line = Decoration.line({ class: 'cm-section-heading' });
const stars = Decoration.mark({ class: 'cm-section-stars' });

export const sectionHeading = EditorView.decorations.compute(['doc'], (state): DecorationSet => {
  const first = state.doc.line(1);
  const found = /^\*+ /.exec(first.text);
  const builder = new RangeSetBuilder<Decoration>();
  if (found) {
    builder.add(first.from, first.from, line);
    builder.add(first.from, first.from + found[0].length, stars);
  }
  return builder.finish();
});
