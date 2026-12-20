/**
 * A URL typed or pasted into the link picker (specs/link-picker "Insert an
 * external link"). Pure, offline: nothing is fetched and nothing is sent to
 * the server.
 */

/** A scheme (two letters or more: `c:\` is a drive, not a link) and a non-space after the colon. */
const SCHEME = /^([a-z][a-z0-9+.-]*):\S/iu;
const WWW = /^www\.[^\s.]\S*$/iu;

/**
 * The link path to write for a picker query, or null when the query is not a
 * URL. A query that begins with a scheme (`http:`, `https:`, `mailto:`,
 * `tel:`, or any typed `scheme:`) followed by a non-space is taken as it
 * stands (trimmed); `www.` followed by a host is promoted to `https://`.
 * Plain words, and a colon followed by a space (`re: something`), are not
 * URLs.
 */
export function detectUrl(query: string): string | null {
  const q = query.trim();
  const m = SCHEME.exec(q);
  if (m && (m[1] as string).length > 1) return q;
  if (WWW.test(q)) return `https://${q}`;
  return null;
}

/** The host (or the whole path) of a link path, for the row's short title: `https://a.example/x` gives `a.example`. */
export function urlLabel(url: string): string {
  const m = /^[a-z][a-z0-9+.-]*:(?:\/\/)?(?:[^@/\s]*@)?([^/?#\s]+)/iu.exec(url);
  const host = m?.[1];
  if (host && /^[a-z][a-z0-9+.-]*:\/\//iu.test(url)) return host.replace(/^www\./iu, '');
  return url.replace(/^[a-z][a-z0-9+.-]*:/iu, '');
}
