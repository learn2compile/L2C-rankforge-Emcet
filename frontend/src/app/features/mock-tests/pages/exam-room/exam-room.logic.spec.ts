import { examClock, examStatus, nextPosition, statusCounts, timeWarning } from './exam-room.logic';

describe('exam room logic', () => {
  const q = (selectedPosition: number | null, markedForReview: boolean, visited: boolean) => ({ selectedPosition, markedForReview, visited });
  it('maps the five palette states', () => {
    expect(examStatus(q(null, false, false))).toBe('not-visited');
    expect(examStatus(q(null, false, true))).toBe('not-answered');
    expect(examStatus(q(2, false, true))).toBe('answered');
    expect(examStatus(q(null, true, true))).toBe('marked');
    expect(examStatus(q(3, true, true))).toBe('answered-marked');
  });
  it('treats an answered question as visited even if the server has no visit flag yet', () => { expect(examStatus({ selectedPosition: 1, markedForReview: false })).toBe('answered'); });
  it('counts each state', () => {
    expect(statusCounts([q(null, false, false), q(1, false, true), q(2, true, true), q(null, true, true), q(null, false, true)])).toEqual({ 'not-visited': 1, 'not-answered': 1, answered: 1, marked: 1, 'answered-marked': 1, total: 5 });
  });
  it('does not run past the last question', () => { expect(nextPosition(3, 160)).toBe(4); expect(nextPosition(160, 160)).toBe(160); });
  it('warns once when 30, 10, 5 and 1 minutes remain', () => {
    expect(timeWarning(1801, 1800)).toBe(30); expect(timeWarning(1800, 1799)).toBeNull(); expect(timeWarning(601, 600)).toBe(10); expect(timeWarning(301, 300)).toBe(5); expect(timeWarning(61, 60)).toBe(1); expect(timeWarning(1, 0)).toBeNull();
  });
  it('formats the exam clock as HH:MM:SS', () => { expect(examClock(10800)).toBe('03:00:00'); expect(examClock(3909)).toBe('01:05:09'); expect(examClock(-1)).toBe('00:00:00'); });
});
