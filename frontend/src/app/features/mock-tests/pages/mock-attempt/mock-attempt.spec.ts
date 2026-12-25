import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { API_BASE_URL } from '../../../../core/config/api.config';
import { clearCsrfCookie, flushMicrotasks, http, providersForApiSpec, signInTestUser } from '../../../../core/testing/api-test-utils';
import { MockAttemptDetail, MockQuestion } from '../../models/mock-test.model';
import { MockAttemptPage } from './mock-attempt';

const q = (position: number, subject: string, extra: Partial<MockQuestion> = {}): MockQuestion => ({
  position, questionId: 100 + position, subject, stem: position === 1 ? String.raw`If \(x^2=4\) then x is` : `Stem ${position}`, isDemo: true, selectedPosition: null, markedForReview: false,
  options: [1, 2, 3, 4].map((p) => ({ position: p, body: `Option ${p}` })), ...extra,
});
const attemptInfo = (extra = {}) => ({ id: 'a1', status: 'in_progress' as const, title: 'Demo Mock', testCode: 'm', durationMinutes: 60, totalQuestions: 3, startedAt: '2026-01-01T00:00:00Z',
  deadlineAt: new Date(Date.now() + 3_600_000).toISOString(), serverNow: new Date().toISOString(), submittedAt: null, autoSubmitted: false, includesDemo: true, isOfficialPattern: false,
  sections: [{ subject: 'math', name: 'Mathematics', from: 1, to: 2 }, { subject: 'physics', name: 'Physics', from: 3, to: 3 }], ...extra });
const open = (): MockAttemptDetail => ({ attempt: attemptInfo(), questions: [q(1, 'math'), q(2, 'math'), q(3, 'physics')] });
const done: MockAttemptDetail = {
  attempt: attemptInfo({ status: 'submitted', submittedAt: '2026-01-01T00:30:00Z', autoSubmitted: true }),
  questions: [q(1, 'math', { selectedPosition: 2, isCorrect: true, correctPosition: 2, explanation: 'Because two' }), q(2, 'math', { selectedPosition: 1, isCorrect: false, correctPosition: 3, explanation: 'Because three' }), q(3, 'physics', { selectedPosition: null, isCorrect: false, correctPosition: 4, explanation: 'Because four' })],
  result: { score: 1, maxScore: 3, correct: 1, incorrect: 1, unanswered: 1, timeSpentSec: 1800, xpAwarded: 4, subjects: [{ subject: 'math', correct: 1, incorrect: 1, unanswered: 0, score: 0.5, maxScore: 2 }, { subject: 'physics', correct: 0, incorrect: 0, unanswered: 1, score: 0, maxScore: 1 }] },
};
const URL = `${API_BASE_URL}/mock-tests/attempts/a1`;

describe('MockAttemptPage', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [MockAttemptPage], providers: [...providersForApiSpec(), provideRouter([]), { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ attemptId: 'a1' }) } } }] });
    signInTestUser();
  });
  afterEach(() => { http().verify(); clearCsrfCookie(); });

  async function load(detail: MockAttemptDetail) {
    const fixture = TestBed.createComponent(MockAttemptPage); fixture.detectChanges();
    http().expectOne(URL).flush(detail); await flushMicrotasks(); fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('sends a student whose attempt is still open to the exam room', async () => {
    const fixture = TestBed.createComponent(MockAttemptPage); const nav = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true); fixture.detectChanges();
    http().expectOne(URL).flush(open()); await flushMicrotasks();
    expect(nav).toHaveBeenCalledWith(['/exam', 'a1'], { replaceUrl: true });
  });

  it('shows the server score, subject table, review with rendered math, and window warnings', async () => {
    const withEvents = { ...done, attempt: { ...done.attempt, windowEvents: 2 } };
    const { el } = await load(withEvents);
    expect(el.querySelector('.big')?.textContent).toContain('1'); expect(el.querySelector('.big')?.textContent).toContain('3');
    expect(el.textContent).toContain('Submitted automatically'); expect(el.textContent).toContain('left the exam window 2 times');
    expect(el.querySelectorAll('.subjects tbody tr').length).toBe(2);
    expect(el.querySelectorAll('.rv').length).toBe(3); expect(el.querySelector('.rv.correct .why')?.textContent).toContain('Because two'); expect(el.querySelector('.rv .katex')).not.toBeNull();
  });

  it('filters the review to wrong or skipped questions', async () => {
    const { fixture, el } = await load(done);
    const chip = (label: string) => Array.from(el.querySelectorAll<HTMLButtonElement>('.chip')).find((b) => b.textContent!.trim() === label)!;
    chip('Wrong').click(); fixture.detectChanges(); expect(el.querySelectorAll('.rv').length).toBe(1);
    chip('Skipped').click(); fixture.detectChanges(); expect(el.querySelector('.rv')?.textContent).toContain('Question 3');
  });

  it('shows an error with retry when the attempt cannot be loaded', async () => {
    const fixture = TestBed.createComponent(MockAttemptPage); fixture.detectChanges();
    http().expectOne(URL).flush({ error: { code: 'NOT_FOUND', message: 'Mock attempt not found.' } }, { status: 404, statusText: 'x' });
    await flushMicrotasks(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-error-state')).not.toBeNull();
  });
});
