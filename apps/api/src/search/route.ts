/**
 * `GET /api/search` (task 5.2). The response shape is documented in server.ts.
 * Read-only: it reads the full-text store and the served index, nothing else.
 */
import type { FastifyInstance } from 'fastify';
import type { NoteType } from '@org-roam-pocket/org';
import type { ServedIndex } from '../notes';
import { sanitizeQuery } from './query';
import type { SnippetSegment } from './store';

/** Notes per page: the default and the maximum of `limit`. */
export const PAGE_SIZE = 50;
/** Longest `q` accepted; longer is 400. Accepted queries are cut further by the sanitiser. */
export const MAX_Q_LENGTH = 1000;

export interface SearchHit {
  /** The nearest node with an ID around the hit (heading node or the file node). */
  nodeId: string;
  /** Heading text, or null when the hit is in the preamble (before the first heading). */
  heading: string | null;
  /** 0-based ordinal of the heading among all headings of the file; -1 for the preamble. */
  headingIx: number;
  /** The snippet as plain text segments; `mark` segments are the matched words. */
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
  /** The commit the results describe (equals `/api/index` rev). */
  rev: string | null;
  /** The words searched for, lower-cased and joined by spaces. */
  query: string;
  /** Number of matching notes. */
  total: number;
  /** Offset of the first group, in notes. */
  offset: number;
  groups: SearchGroup[];
  /** Present when the query has fewer than two letters or digits (nothing searched). */
  tooShort?: true;
}

const QUERY_SCHEMA = {
  type: 'object',
  properties: {
    q: { type: 'string', maxLength: MAX_Q_LENGTH, default: '' },
    offset: { type: 'integer', minimum: 0, maximum: 1_000_000, default: 0 },
    limit: { type: 'integer', minimum: 1, maximum: PAGE_SIZE, default: PAGE_SIZE },
  },
} as const;

interface SearchQuery {
  q: string;
  offset: number;
  limit: number;
}

export function registerSearch(app: FastifyInstance, index: ServedIndex): void {
  app.get<{ Querystring: SearchQuery }>(
    '/api/search',
    { schema: { querystring: QUERY_SCHEMA } },
    async (req, reply) => {
      const fts = index.fts;
      // Only a store synced by this index's last rebuild answers: a cache left by
      // an earlier start (clone or build failed since) is never searched.
      const synced = index.ftsResult === 'rebuilt' || index.ftsResult === 'reused';
      if (!fts?.available || !synced) {
        return reply.code(503).send({ error: 'search unavailable' });
      }
      const { q, offset, limit } = req.query;
      const sq = sanitizeQuery(q);
      const query = sq.words.join(' ');
      let rev;
      let page;
      try {
        rev = fts.rev;
        if (rev !== index.rev) {
          return reply.code(503).send({ error: 'search unavailable' });
        }
        if (sq.match === null) {
          const res: SearchResponse = {
            rev,
            query,
            offset,
            total: 0,
            groups: [],
            tooShort: true,
          };
          return res;
        }
        page = fts.search(sq.match, offset, limit);
      } catch (err) {
        // Never log the query (note text the user typed) or SQLite's message.
        req.log.error({ err: { name: (err as Error).name } }, 'search failed');
        return reply.code(500).send({ error: 'internal error' });
      }
      const groups: SearchGroup[] = page.groups.map((g) => {
        const node = index.node(g.fileId);
        return {
          id: g.fileId,
          title: node?.title ?? '',
          type: node?.type ?? 'note',
          file: node?.file ?? '',
          hits: g.hits,
        };
      });
      const res: SearchResponse = {
        rev,
        query,
        offset,
        total: page.total,
        groups,
      };
      return res;
    },
  );
}
