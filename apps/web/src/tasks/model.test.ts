/** @vitest-environment node */
/**
 * tasks.md 4.1: the Agenda/Backlog model, over synthetic `Task`/`TaskDate`
 * data (no prototype fixtures, design D6). "today" is always an explicit
 * `Date` built from local Y/M/D, as every caller of the model does.
 */
import { describe, expect, it } from 'vitest';
import type { Task, TaskDate } from '@org-roam-pocket/org';
import {
  backlogLinkLabel,
  dueOffset,
  groupOf,
  groupTasks,
  isRepeating,
  notesByOpenCountThenTitle,
  plan,
  relative,
} from './model';

let seq = 0;
function date(iso: string, extra: Partial<TaskDate> = {}): TaskDate {
  return { date: iso, ...extra };
}
function task(overrides: Partial<Task> = {}): Task {
  seq += 1;
  return {
    noteId: `note-${seq}`,
    noteTitle: `Note ${seq}`,
    journal: false,
    file: `notes/note-${seq}.org`,
    ordinal: 0,
    line: '* TODO Sample task',
    keyword: 'TODO',
    priority: null,
    title: 'Sample task',
    tags: [],
    scheduled: null,
    deadline: null,
    closed: null,
    path: [],
    ...overrides,
  };
}

describe('earlier of two dates', () => {
  it('a schedule earlier than the deadline decides the offset', () => {
    const today = new Date(2026, 11, 20);
    const t = task({ scheduled: date('2026-12-21'), deadline: date('2026-12-24') });
    expect(dueOffset(t, today)).toBe(1);
  });

  it('a deadline earlier than the schedule decides the offset', () => {
    const today = new Date(2026, 11, 20);
    const t = task({ scheduled: date('2026-12-24'), deadline: date('2026-12-21') });
    expect(dueOffset(t, today)).toBe(1);
  });

  it('only one date present is used on its own', () => {
    const today = new Date(2026, 11, 20);
    expect(dueOffset(task({ scheduled: date('2026-12-22') }), today)).toBe(2);
    expect(dueOffset(task({ deadline: date('2026-12-18') }), today)).toBe(-2);
    expect(dueOffset(task(), today)).toBeUndefined();
  });
});

describe('deadline wins a tie', () => {
  it('equal schedule and deadline: the deadline is grouped by', () => {
    const today = new Date(2026, 11, 20);
    const t = task({ scheduled: date('2026-12-20'), deadline: date('2026-12-20') });
    expect(dueOffset(t, today)).toBe(0);
    expect(plan(t, today, false)?.label).toBe('Due today');
  });
});

describe('warning period and time of day are ignored', () => {
  it('a time of day does not move the offset', () => {
    const today = new Date(2026, 11, 20);
    const t = task({ scheduled: date('2026-12-22', { time: '09:00' }) });
    expect(dueOffset(t, today)).toBe(2);
  });

  it('a warning period does not move the offset', () => {
    const today = new Date(2026, 11, 20);
    const t = task({ deadline: date('2026-12-24', { warning: '-2d' }) });
    expect(dueOffset(t, today)).toBe(4);
  });
});

describe('range counts by its start', () => {
  it('a ranged timestamp is grouped by its start date, not its end', () => {
    const today = new Date(2026, 11, 20);
    const t = task({ scheduled: date('2026-12-21', { end: '2026-12-28' }) });
    expect(dueOffset(t, today)).toBe(1);
    expect(groupOf(t, today)).toBe('next7');
  });
});

describe('repeating by repeater or LOOP', () => {
  it('a repeater on the schedule is repeating', () => {
    expect(isRepeating(task({ scheduled: date('2026-12-20', { repeater: '+1w' }) }))).toBe(true);
  });
  it('a repeater on the deadline is repeating', () => {
    expect(isRepeating(task({ deadline: date('2026-12-20', { repeater: '.+1d' }) }))).toBe(true);
  });
  it('the LOOP keyword is repeating even with no repeater', () => {
    expect(isRepeating(task({ keyword: 'LOOP', scheduled: date('2026-12-20') }))).toBe(true);
  });
  it('a plain TODO with no repeater is not repeating', () => {
    expect(isRepeating(task({ scheduled: date('2026-12-20') }))).toBe(false);
  });
});

describe('DST-crossing day offsets', () => {
  it('spans a spring-forward change without losing or gaining a day', () => {
    // US DST begins 2027-03-14; a local-midnight diff in milliseconds would
    // be 23 hours short, not a whole calendar day.
    const today = new Date(2027, 2, 10); // Mar 10
    const t = task({ scheduled: date('2027-03-20') }); // Mar 20, past the change
    expect(dueOffset(t, today)).toBe(10);
  });

  it('spans a fall-back change without losing or gaining a day', () => {
    // US DST ends 2026-11-01.
    const today = new Date(2026, 9, 28); // Oct 28
    const t = task({ deadline: date('2026-11-05') });
    expect(dueOffset(t, today)).toBe(8);
  });
});

describe('agenda groups and order', () => {
  it('groups by offset and orders each agenda group by date', () => {
    const today = new Date(2026, 11, 20);
    const overdue2 = task({ scheduled: date('2026-12-18'), title: 'overdue2' });
    const overdue1 = task({ scheduled: date('2026-12-19'), title: 'overdue1' });
    const todayTask = task({ scheduled: date('2026-12-20'), title: 'today' });
    const next7far = task({ scheduled: date('2026-12-27'), title: 'next7far' });
    const next7near = task({ scheduled: date('2026-12-21'), title: 'next7near' });
    const later = task({ scheduled: date('2026-12-29'), title: 'later' });
    const undated = task({ title: 'undated' });
    const byGroup = groupTasks(
      [next7far, undated, later, overdue1, todayTask, next7near, overdue2],
      today,
    );
    expect(byGroup.get('overdue')?.map((t) => t.title)).toEqual(['overdue2', 'overdue1']);
    expect(byGroup.get('today')?.map((t) => t.title)).toEqual(['today']);
    expect(byGroup.get('next7')?.map((t) => t.title)).toEqual(['next7near', 'next7far']);
    expect(byGroup.get('later')?.map((t) => t.title)).toEqual(['later']);
    expect(byGroup.get('unscheduled')?.map((t) => t.title)).toEqual(['undated']);
  });
});

describe('backlog link wording', () => {
  it('both parts present', () => {
    expect(backlogLinkLabel(3, 5)).toBe('Backlog · 3 later · 5 undated');
  });
  it('a zero part is dropped: no later', () => {
    expect(backlogLinkLabel(0, 5)).toBe('Backlog · 5 undated');
  });
  it('a zero part is dropped: no undated', () => {
    expect(backlogLinkLabel(4, 0)).toBe('Backlog · 4 later');
  });
  it('both zero: the bare word', () => {
    expect(backlogLinkLabel(0, 0)).toBe('Backlog');
  });
});

describe('notes by open count then title', () => {
  it('most open tasks first, ties broken by title', () => {
    const noteA = task({ noteId: 'n-a', noteTitle: 'Alpha garden', title: 'a1' });
    const noteA2 = task({ noteId: 'n-a', noteTitle: 'Alpha garden', title: 'a2' });
    const noteB = task({ noteId: 'n-b', noteTitle: 'Beta garden', title: 'b1' });
    const noteC1 = task({ noteId: 'n-c', noteTitle: 'Charlie garden', title: 'c1' });
    const noteC2 = task({ noteId: 'n-c', noteTitle: 'Charlie garden', title: 'c2' });
    const groups = notesByOpenCountThenTitle([noteB, noteA, noteC1, noteA2, noteC2]);
    expect(groups.map((g) => g.noteTitle)).toEqual([
      'Alpha garden',
      'Charlie garden',
      'Beta garden',
    ]);
    expect(groups.map((g) => g.tasks.length)).toEqual([2, 2, 1]);
  });

  it('an equal count ties on title alone', () => {
    const noteZ = task({ noteId: 'n-z', noteTitle: 'Zinnia', title: 'z1' });
    const noteY = task({ noteId: 'n-y', noteTitle: 'Yarrow', title: 'y1' });
    const groups = notesByOpenCountThenTitle([noteZ, noteY]);
    expect(groups.map((g) => g.noteTitle)).toEqual(['Yarrow', 'Zinnia']);
  });
});

describe('relative wording (model helper used by plan)', () => {
  it('covers today, tomorrow, overdue, days, weeks and months', () => {
    expect(relative(0)).toBe('today');
    expect(relative(1)).toBe('tomorrow');
    expect(relative(-1)).toBe('1 day overdue');
    expect(relative(-5)).toBe('5 days overdue');
    expect(relative(5)).toBe('in 5 days');
    expect(relative(21)).toBe('in 3 weeks');
    expect(relative(90)).toBe('in 3 months');
  });
});
