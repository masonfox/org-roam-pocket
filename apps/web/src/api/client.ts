import type { NoteType } from '@org-roam-pocket/org';

/**
 * The read-only part of the API the read view and Find use (task 2.5 and 5.2
 * endpoints). Both only ever issue GET requests: they never save, normalise
 * or send note text back (read-view is strictly read-only).
 */

/** A node in the index snapshot (`GET /api/index`). */
export interface IndexNode {
  id: string;
  title: string;
  aliases: string[];
  file: string;
  level: number;
  olp: string[] | null;
  tags: string[];
  type: NoteType;
}

export interface IndexSnapshot {
  rev: string | null;
  builtAt: string;
  nodes: IndexNode[];
  links: { source: string; dest: string; type: string }[];
}

export interface BacklinkRowData {
  sourceId: string;
  sourceTitle: string;
  sourceType: NoteType;
  snippet?: string;
}

/** `GET /api/notes/:id`: the node, its file's text at `rev`, and its backlinks. */
export interface NoteResponse extends IndexNode {
  rev: string;
  text: string;
  backlinks: BacklinkRowData[];
}

/** A run of snippet text; `mark` runs are the matched words (rendered as `<mark>`). */
export interface SnippetSegment {
  text: string;
  mark: boolean;
}

/*
 * `GET /api/search` (task 5.2). Mirrors `apps/api/src/search/route.ts`, which
 * the web app cannot import.
 */
export interface SearchHit {
  /** The nearest node with an ID around the hit. */
  nodeId: string;
  /** Heading text, or null for the preamble. */
  heading: string | null;
  /** 0-based ordinal of the heading among the file's headings; -1 for the preamble. */
  headingIx: number;
  snippet: SnippetSegment[];
}

export interface SearchGroup {
  /** The note (file node) ID. */
  id: string;
  title: string;
  type: NoteType;
  file: string;
  /** Up to three hits, best first. */
  hits: SearchHit[];
}

export interface SearchResponse {
  rev: string | null;
  query: string;
  /** Number of matching notes. */
  total: number;
  /** Offset of the first group, in notes. */
  offset: number;
  groups: SearchGroup[];
  /** The query has fewer than two letters or digits: nothing was searched. */
  tooShort?: true;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface NotesApi {
  getIndex(signal?: AbortSignal): Promise<IndexSnapshot>;
  getNote(id: string, signal?: AbortSignal): Promise<NoteResponse>;
  /** Full-text search: up to 50 notes from `offset` (counted in notes). */
  search(q: string, offset: number, signal?: AbortSignal): Promise<SearchResponse>;
}

/** The HTTP client: same-origin `/api`, GET only. `fetchImpl` is injectable for tests. */
export function httpApi(base = '', fetchImpl: typeof fetch = (...a) => fetch(...a)): NotesApi {
  async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
    const res = await fetchImpl(`${base}${path}`, {
      method: 'GET',
      headers: { accept: 'application/json' },
      ...(signal ? { signal } : {}),
    });
    if (!res.ok) throw new ApiError(res.status, `GET ${path} failed with ${res.status}`);
    return (await res.json()) as T;
  }
  return {
    getIndex: (signal) => get<IndexSnapshot>('/api/index', signal),
    getNote: (id, signal) => get<NoteResponse>(`/api/notes/${encodeURIComponent(id)}`, signal),
    search: (q, offset, signal) =>
      get<SearchResponse>(
        `/api/search?${new URLSearchParams({ q, offset: String(offset) }).toString()}`,
        signal,
      ),
  };
}
