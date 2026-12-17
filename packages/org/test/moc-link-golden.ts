import { indexFile } from '../src/indexer';
import { linkPlan } from '../src/moc-link';
import { MOC_LINK_ROOT, type MocLinkStep } from './moc-link-cases';

/** A file's node as a link names it: its file-level ID and title. */
export function targetOf(text: string, file: string): { id: string; title: string } {
  const idx = indexFile(text, file);
  const node = idx.nodes.find((n) => n.level === 0);
  if (!node) throw new Error(`no file node in ${file}`);
  return { id: node.id, title: node.title };
}

/** Applies one step to the corpus `files` (path -> text), in place. */
export function applyMocLinkStep(files: Map<string, string>, step: MocLinkStep): void {
  const noteText = files.get(step.note);
  const mocText = files.get(step.moc);
  if (noteText === undefined || mocText === undefined) throw new Error('missing file');
  const out = linkPlan(
    { noteText, mocText },
    {
      note: targetOf(noteText, step.note),
      moc: targetOf(mocText, step.moc),
      parentIsRoot: step.moc === MOC_LINK_ROOT,
    },
  );
  if (out === 'already-linked') throw new Error(`already linked: ${step.shows}`);
  files.set(step.note, out.noteText);
  files.set(step.moc, out.mocText);
}
