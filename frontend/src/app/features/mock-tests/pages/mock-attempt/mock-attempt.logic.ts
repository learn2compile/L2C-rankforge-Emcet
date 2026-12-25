import { MockQuestion } from '../../models/mock-test.model';

/** "1:05:09" or "04:30". Never negative. */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = s % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(sec)}` : `${two(m)}:${two(sec)}`;
}

/** Seconds left, using the server clock: `offsetMs` is (server time at load) minus (device time at load), so a wrong device clock cannot change it. */
export function secondsLeft(deadlineAt: string, offsetMs: number, deviceNow: number): number {
  return Math.max(0, Math.ceil((new Date(deadlineAt).getTime() - (deviceNow + offsetMs)) / 1000));
}

export type PaletteState = 'answered' | 'marked' | 'marked-answered' | 'unanswered';
export function paletteState(q: Pick<MockQuestion, 'selectedPosition' | 'markedForReview'>): PaletteState {
  const answered = q.selectedPosition !== null;
  if (q.markedForReview) return answered ? 'marked-answered' : 'marked';
  return answered ? 'answered' : 'unanswered';
}

export function counts(questions: Pick<MockQuestion, 'selectedPosition' | 'markedForReview'>[]): { answered: number; unanswered: number; marked: number } {
  const answered = questions.filter((q) => q.selectedPosition !== null).length;
  return { answered, unanswered: questions.length - answered, marked: questions.filter((q) => q.markedForReview).length };
}

export function formatDuration(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60); const s = totalSeconds % 60;
  return m > 0 ? `${m} min ${s} s` : `${s} s`;
}
