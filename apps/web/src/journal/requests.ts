/**
 * Building journal requests (tasks 9.1 and 9.3). A request carries the day it
 * was captured on: the day shown when the user started adding (a picked date,
 * or the device's today at that moment). Sending it later, even after
 * midnight, never changes its day (journal-today "Written offline before
 * midnight, synced after"; the queue of batch 11 stores these requests).
 */
import { journalLengthProblem, type TopicTarget } from '@org-roam-pocket/org';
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
  return journalLengthProblem({
    line: req.under.line,
    under: req.under.text,
    ...(req.under.fallback !== undefined ? { fallback: req.under.fallback } : {}),
  });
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
