import type { NoteType } from '@org-roam-pocket/org';

/**
 * The read-only part of the API the read view uses (task 2.5 endpoints). The
 * read view only ever issues GET requests: it never saves, normalises or
 * sends note text back (read-view is strictly read-only).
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
  };
}
