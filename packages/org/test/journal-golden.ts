import { appendTopic, appendUnderTopic, newJournalText } from '../src/journal';
import type { JournalCase } from './journal-cases';

/** Applies a case's steps to its before text (null: a new day). */
export function applyJournalCase(c: JournalCase, before: string | null): string {
  let text = before;
  for (const step of c.steps) {
    if (step.kind === 'topic') {
      text = text === null ? newJournalText(c.day, step.entry) : appendTopic(text, step.entry);
    } else {
      if (text === null) throw new Error('no topic to add under');
      const next = appendUnderTopic(text, step.target, step.text);
      if (next === null) throw new Error(`no topic ${step.target.line}`);
      text = next;
    }
  }
  if (text === null) throw new Error('no steps');
  return text;
}
