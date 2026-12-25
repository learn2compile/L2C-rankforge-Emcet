import { counts, formatClock, formatDuration, paletteState, secondsLeft } from './mock-attempt.logic';

describe('mock attempt logic', () => {
  it('formats the clock', () => { expect(formatClock(3909)).toBe('1:05:09'); expect(formatClock(270)).toBe('04:30'); expect(formatClock(-5)).toBe('00:00'); });
  it('uses the server clock, not the device clock', () => {
    const deadline = '2026-01-01T10:00:00.000Z';
    const serverNow = Date.parse('2026-01-01T09:00:00.000Z');
    const deviceAtLoad = Date.parse('2026-01-01T12:00:00.000Z'); // device is 3 hours fast
    const offset = serverNow - deviceAtLoad;
    expect(secondsLeft(deadline, offset, deviceAtLoad)).toBe(3600);
    expect(secondsLeft(deadline, offset, deviceAtLoad + 600_000)).toBe(3000);
    expect(secondsLeft(deadline, offset, deviceAtLoad + 9_999_999)).toBe(0);
  });
  it('classifies palette buttons', () => {
    expect(paletteState({ selectedPosition: null, markedForReview: false })).toBe('unanswered');
    expect(paletteState({ selectedPosition: 2, markedForReview: false })).toBe('answered');
    expect(paletteState({ selectedPosition: null, markedForReview: true })).toBe('marked');
    expect(paletteState({ selectedPosition: 1, markedForReview: true })).toBe('marked-answered');
  });
  it('counts answered, unanswered and marked', () => {
    expect(counts([{ selectedPosition: 1, markedForReview: false }, { selectedPosition: null, markedForReview: true }, { selectedPosition: null, markedForReview: false }])).toEqual({ answered: 1, unanswered: 2, marked: 1 });
  });
  it('formats a duration', () => { expect(formatDuration(125)).toBe('2 min 5 s'); expect(formatDuration(42)).toBe('42 s'); });
});
