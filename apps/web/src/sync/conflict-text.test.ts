import { describe, expect, it } from 'vitest';
import {
  changedSections,
  diffLines,
  hasMarkers,
  lineBreakOf,
  linesOf,
  markerText,
  otherSideLabel,
  pushedLabel,
  subjectTag,
  yourSideLabel,
} from './conflict-text';

/** Joins one side of a diff back together. */
const side = (text: string, other: string, which: 'mine' | 'theirs') =>
  diffLines(text, other)
    .map((s) => (s.kind === 'same' ? s.lines.join('') : s[which].join('')))
    .join('');

describe('side labels (sync-and-conflict: Side labels come from the commit)', () => {
  it('spec: Emacs commit: #desktop: is "Emacs · desktop", with the time as "pushed 9:41"', () => {
    expect(otherSideLabel('#desktop: UPDATE sample_idea.org - 2026-12-14 09:41 AM')).toBe(
      'Emacs · desktop',
    );
    const now = new Date(2026, 11, 14, 12, 0);
    expect(pushedLabel(new Date(2026, 11, 14, 9, 41).toISOString(), now)).toBe('pushed 9:41');
  });

  it('spec: Unknown tag: #laptop: is "Emacs · laptop"', () => {
    expect(otherSideLabel('#laptop: UPDATE sample_idea.org - 2026-12-14 09:41 AM')).toBe(
      'Emacs · laptop',
    );
  });

  it('spec: No tag: a message with no tag is "Elsewhere"', () => {
    expect(otherSideLabel('Fix a typo in the sample idea')).toBe('Elsewhere');
    expect(otherSideLabel('')).toBe('Elsewhere');
    // A # with no colon after the word is not a tag.
    expect(otherSideLabel('#desktop UPDATE sample_idea.org')).toBe('Elsewhere');
  });

  it("the app's own tag reads Pocket, and the user's side names the device", () => {
    expect(otherSideLabel('#pocket: UPDATE sample_idea.org - 2026-12-14 09:41 AM')).toBe('Pocket');
    expect(yourSideLabel('iPhone')).toBe('Your edit · iPhone');
    expect(subjectTag('#desktop: x')).toBe('desktop');
    expect(subjectTag('desktop: x')).toBeNull();
  });

  it('pushed label: an earlier day shows the date; an unreadable time shows nothing', () => {
    const now = new Date(2026, 11, 16, 8, 0);
    expect(pushedLabel(new Date(2026, 11, 14, 21, 5).toISOString(), now)).toBe(
      'pushed Dec 14, 21:05',
    );
    expect(pushedLabel('not a time', now)).toBe('');
  });
});

describe('line diff', () => {
  const cases: [string, string, string][] = [
    ['LF', 'a\nb\nc\n', 'a\nB\nc\n'],
    ['CRLF', 'a\r\nb\r\nc\r\n', 'a\r\nB\r\nc\r\nd\r\n'],
    ['mixed', 'a\r\nb\nc', 'a\nb\r\nc\n'],
    ['empty mine', '', 'only theirs\n'],
    ['no final newline', 'x\ny', 'x\nz'],
  ];

  it.each(cases)('%s: each side joins back to its exact bytes', (_n, mine, theirs) => {
    expect(side(mine, theirs, 'mine')).toBe(mine);
    expect(side(mine, theirs, 'theirs')).toBe(theirs);
  });

  it('lines keep their own line break', () => {
    expect(linesOf('a\r\nb\nc')).toEqual(['a\r\n', 'b\n', 'c']);
    expect(lineBreakOf('a\r\nb\n')).toBe('\r\n');
    expect(lineBreakOf('a\nb\r\n')).toBe('\n');
  });

  it('Changed section: each changed place with up to two shared lines around it', () => {
    const mine = '1\n2\n3\n4\nmine\n6\n7\n8\n';
    const theirs = '1\n2\n3\n4\ntheirs\n6\n7\n8\n';
    expect(changedSections(mine, theirs)).toEqual([
      { before: ['3\n', '4\n'], mine: ['mine\n'], theirs: ['theirs\n'], after: ['6\n', '7\n'] },
    ]);
    expect(changedSections('same\n', 'same\n')).toEqual([]);
  });
});

describe('Merge by hand text', () => {
  it('wraps each changed place in marker lines, mine first, in the file line break', () => {
    const text = markerText(
      'a\r\nmine\r\nc\r\n',
      'a\r\ntheirs\r\nc\r\n',
      'Your edit · iPhone',
      'Emacs · desktop',
    );
    expect(text).toBe(
      'a\r\n<<<<<<< Your edit · iPhone\r\nmine\r\n=======\r\ntheirs\r\n>>>>>>> Emacs · desktop\r\nc\r\n',
    );
    expect(hasMarkers(text)).toBe(true);
  });

  it('a side ending without a newline gets one before the next marker line', () => {
    expect(markerText('x\nmine', 'x\ntheirs', 'M', 'T')).toBe(
      'x\n<<<<<<< M\nmine\n=======\ntheirs\n>>>>>>> T\n',
    );
  });

  it('marker lines are found at a line start only, with CR, space, tab or the end after', () => {
    expect(hasMarkers('=======')).toBe(true);
    expect(hasMarkers('a\n=======\r\nb')).toBe(true);
    expect(hasMarkers('a\n>>>>>>> T\n')).toBe(true);
    expect(hasMarkers('a ======= b\n')).toBe(false);
    expect(hasMarkers('========\n')).toBe(false);
    expect(hasMarkers('<<<<<<<x\n')).toBe(false);
  });
});
