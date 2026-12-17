/**
 * Building journal requests (tasks 9.1 and 9.3). A request carries the day it
 * was captured on: the day shown when the user started adding (a picked date,
 * or the device's today at that moment). Sending it later, even after
 * midnight, never changes its day (journal-today "Written offline before
 * midnight, synced after"; the queue of batch 11 stores these requests).
 */
import { journalLengthProblem, topicProblem, type TopicTarget } from '@org-roam-pocket/org';
import type { JournalRequest } from '../api/client';
import { today, type Clock } from './clock';

/** The day an entry is captured on: the picked day, else the device's today right now. */
export function captureDay(clock: Clock, picked: string | null): string {
  return picked ?? today(clock);
}

/**
 * Why the journal route would refuse `req` for its length (the server's own
 * limits), or null (review round 1, PI). Checked before sending or queuing.
 */
export function journalRequestProblem(req: JournalRequest): string | null {
  if (req.topic) {
    return journalLengthProblem({
      heading: req.topic.heading,
      ...(req.topic.body !== undefined ? { body: req.topic.body } : {}),
    });
  }
  const { fallback } = req.under;
  // The server's own rule for a fallback (at least one character, a topic it
  // could add): one it refuses would block every later entry (round 2, QC).
  if (fallback !== undefined && (fallback === '' || topicProblem({ heading: fallback }) !== null)) {
    return NO_FALLBACK_NAME;
  }
  return journalLengthProblem({
    line: req.under.line,
    under: req.under.text,
    ...(req.under.fallback !== undefined ? { fallback: req.under.fallback } : {}),
  });
}

/** Why an entry under a heading with no usable name is not added (round 2, QC). */
export const NO_FALLBACK_NAME =
  'The heading it goes under has no name to add it under if it changes meanwhile. Nothing was added.';

/**
 * The name a queued subtopic's fallback topic gets: the heading as the read
 * view shows it, or, when that is empty (a heading of tags only, such as
 * `* :garden:`), the heading line without its stars (round 2, QC).
 */
export function fallbackName(name: string, line: string): string {
  return name.trim() !== '' ? name : line.replace(/^\*+[ \t]*/u, '').trim();
}

/** A new topic for `date`. */
export function topicRequest(date: string, heading: string, body: string): JournalRequest {
  return { date, topic: body.trim() === '' ? { heading } : { heading, body } };
}

/** Text under the topic `target` of `date`'s text at `baseRev`. */
export function underRequest(
  date: string,
  target: TopicTarget,
  baseRev: string,
  text: string,
): JournalRequest {
  return { date, under: { ordinal: target.ordinal, line: target.line, baseRev, text } };
}
