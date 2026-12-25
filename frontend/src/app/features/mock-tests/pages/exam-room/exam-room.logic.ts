import { MockQuestion } from '../../models/mock-test.model';

/** The five palette states of the EAPCET computer-based test. */
export type ExamStatus = 'not-visited' | 'not-answered' | 'answered' | 'marked' | 'answered-marked';

export function examStatus(q: Pick<MockQuestion, 'selectedPosition' | 'markedForReview' | 'visited'>): ExamStatus {
  const answered = q.selectedPosition !== null;
  if (q.markedForReview) return answered ? 'answered-marked' : 'marked';
  if (answered) return 'answered';
  return q.visited ? 'not-answered' : 'not-visited';
}

export const STATUS_LABEL: Record<ExamStatus, string> = {
  'not-visited': 'Not visited', 'not-answered': 'Not answered', answered: 'Answered', marked: 'Marked for review', 'answered-marked': 'Answered and marked for review',
};

export interface StatusCounts { 'not-visited': number; 'not-answered': number; answered: number; marked: number; 'answered-marked': number; total: number }

export function statusCounts(questions: Pick<MockQuestion, 'selectedPosition' | 'markedForReview' | 'visited'>[]): StatusCounts {
  const out: StatusCounts = { 'not-visited': 0, 'not-answered': 0, answered: 0, marked: 0, 'answered-marked': 0, total: questions.length };
  for (const q of questions) out[examStatus(q)] += 1;
  return out;
}

/** The question that follows `position`; the last question of a section continues into the next section, and the very last stays put. */
export function nextPosition(position: number, total: number): number { return Math.min(total, position + 1); }

/** The time-left warnings of the real exam, in minutes. Returns the warning to show now (or null) given the previous and current seconds left. */
export function timeWarning(prevSeconds: number, nowSeconds: number): number | null {
  for (const minutes of [30, 10, 5, 1]) if (prevSeconds > minutes * 60 && nowSeconds <= minutes * 60 && nowSeconds > 0) return minutes;
  return null;
}

/** "HH:MM:SS" exactly as the exam clock shows it. */
export function examClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(s / 3600))}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;
}
