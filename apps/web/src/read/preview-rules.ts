/**
 * Preview type and "no preview" rules (design.md decision 4; session-preview
 * spec "Local text comes first", "Preview is read-only"). Looked up before
 * the first render, so a note that has any reason to skip its preview never
 * flashes one.
 */
import type { NoteResponse } from '../api/client';
import type { PreviewOf } from '../api/preview-memory';
import { deviceDrafts } from '../sync/model';
import { readDraft, type DraftStorage } from '../editor/drafts';

/** The storage `deviceDrafts` needs to list every stored draft, not only one note's. */
export type ListableDraftStorage = DraftStorage & Pick<Storage, 'key' | 'length'>;

/** What a preview renders: every field `NoteResponse` has except `rev` — passing this to
 * edit code (which needs `rev` for `baseRev`) fails to compile (design 4, "structurally
 * unable to become an edit base"). */
export type NotePreview = PreviewOf<NoteResponse>;

/** Why no preview is shown for a note, or null when one may be. */
export type NoPreviewReason =
  | 'just-created'
  | 'edit-on-open'
  | 'save-out'
  | 'conflict'
  | 'draft'
  | 'other-view-draft'
  | 'subtopic-open';

export interface NoPreviewContext {
  noteId: string;
  /** The note's file, if known (from the index); needed to catch another view's draft. */
  file?: string | null;
  storage: ListableDraftStorage | null;
  /**
   * A draft of this note the shell holds because storage could not (round 3,
   * HC): counts the same as a stored draft.
   */
  shellHeldDraft?: boolean;
  /** A save of this note is out anywhere in the page (`isSaving`). */
  saving: boolean;
  /** "Open as note", or a note opened to edit at once (just created). */
  openInEdit?: boolean;
  editOnOpen?: boolean;
  /** Today only: an open subtopic composer holds text for the day shown (Quick Add excluded). */
  subtopicHeld?: boolean;
}

/**
 * The reason no preview should be shown for this note (or day), or null when
 * a preview may be shown. Checked before the first render: a positive answer
 * here means the cold path runs exactly as before, including "never Read
 * first when a draft waits".
 */
export function noPreviewReason(ctx: NoPreviewContext): NoPreviewReason | null {
  if (ctx.editOnOpen) return 'edit-on-open';
  if (ctx.openInEdit) return 'just-created';
  if (ctx.saving) return 'save-out';
  if (ctx.subtopicHeld) return 'subtopic-open';
  if (ctx.shellHeldDraft) return 'draft';
  const own = readDraft(ctx.storage, ctx.noteId);
  if (own) return own.conflictId !== undefined ? 'conflict' : 'draft';
  if (ctx.file) {
    const other = deviceDrafts(ctx.storage).find(
      (d) => d.noteId !== ctx.noteId && d.file === ctx.file,
    );
    if (other) return 'other-view-draft';
  }
  return null;
}
