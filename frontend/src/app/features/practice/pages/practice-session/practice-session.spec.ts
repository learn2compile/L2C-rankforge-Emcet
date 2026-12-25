import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { API_BASE_URL } from '../../../../core/config/api.config';
import { clearCsrfCookie, flushMicrotasks, http, providersForApiSpec, signInTestUser } from '../../../../core/testing/api-test-utils';
import { PracticeQuestion, PracticeSessionDetail } from '../../models/practice.model';
import { PracticeSessionPage } from './practice-session';

const q = (position: number, extra: Partial<PracticeQuestion> = {}): PracticeQuestion => ({
  position, questionId: 100 + position, stem: `Stem ${position}`, difficulty: 'easy', topic: 'Sets', isDemo: false, selectedPosition: null, bookmarked: false,
  options: [1, 2, 3, 4].map((p) => ({ position: p, body: `Option ${p} of ${position}` })), ...extra,
});
const info = { id: 's1', status: 'in_progress' as const, totalQuestions: 3, startedAt: '2026-12-01T00:00:00Z', submittedAt: null, includesDemo: false, difficulty: null, subject: { code: 'math', name: 'Mathematics' }, topic: null };
const inProgress = (questions = [q(1), q(2), q(3)]): PracticeSessionDetail => ({ session: info, questions });
const submitted: PracticeSessionDetail = {
  session: { ...info, status: 'submitted', submittedAt: '2026-12-01T00:10:00Z' },
  result: { correct: 1, incorrect: 1, unanswered: 1, scorePercent: 33.33, timeSpentSec: 600, xpAwarded: 9 },
  questions: [q(1, { selectedPosition: 2, isCorrect: true, correctPosition: 2, explanation: 'Because one' }), q(2, { selectedPosition: 1, isCorrect: false, correctPosition: 3, explanation: 'Because two' }), q(3, { isCorrect: false, correctPosition: 4, explanation: 'Because three' })],
};
const URL = `${API_BASE_URL}/practice/sessions/s1`;

describe('PracticeSessionPage', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [PracticeSessionPage], providers: [...providersForApiSpec(), { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ sessionId: 's1' }) } } }] });
    signInTestUser();
  });
  afterEach(() => { http().verify(); clearCsrfCookie(); });

  async function open(detail: PracticeSessionDetail) {
    const fixture = TestBed.createComponent(PracticeSessionPage); fixture.detectChanges();
    http().expectOne(URL).flush(detail); await flushMicrotasks(); fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }
  const click = (el: HTMLElement, selector: string, nth = 0) => el.querySelectorAll<HTMLButtonElement>(selector)[nth].click();
  const text = (el: HTMLElement, selector: string, label: RegExp) => Array.from(el.querySelectorAll<HTMLButtonElement>(selector)).find((b) => label.test(b.textContent ?? ''))!;

  it('shows one question with its options and never any answer key or explanation while in progress', async () => {
    const { el } = await open(inProgress());
    expect(el.textContent).toContain('Stem 1'); expect(el.textContent).not.toContain('Stem 2');
    expect(el.querySelectorAll('.options button').length).toBe(4);
    expect(el.textContent).not.toMatch(/Correct answer|Why:|Because/);
  });

  it('saves a choice to the server as soon as it is made, and shows it saved', async () => {
    const { fixture, el } = await open(inProgress());
    click(el, '.options button', 1); fixture.detectChanges(); await flushMicrotasks();
    const req = http().expectOne(`${URL}/answers`);
    expect(req.request.body).toEqual({ position: 1, selectedPosition: 2 });
    expect(el.querySelector('.options button.selected')?.textContent).toContain('Option 2');
    req.flush({ position: 1, selectedPosition: 2 }); await flushMicrotasks(); fixture.detectChanges();
    expect(el.querySelector('.savebar')?.textContent).toContain('Saved');
  });

  it('a failed save is shown and can be retried, and nothing is lost', async () => {
    const { fixture, el } = await open(inProgress());
    click(el, '.options button', 0); await flushMicrotasks();
    http().expectOne(`${URL}/answers`).error(new ProgressEvent('error'), { status: 0 });
    await flushMicrotasks(); fixture.detectChanges();
    expect(el.querySelector('.savebar')?.textContent).toContain('Not saved yet');
    expect(el.querySelector('.options button.selected')).not.toBeNull(); // the choice is still on screen
    click(el, '.savebar button.link', 0); await flushMicrotasks(); // Retry
    http().expectOne(`${URL}/answers`).flush({ position: 1, selectedPosition: 1 }); await flushMicrotasks(); fixture.detectChanges();
    expect(el.querySelector('.savebar')?.textContent).toContain('Saved');
  });

  it('the last click wins when a slow save for an earlier choice finishes late', async () => {
    const { fixture, el } = await open(inProgress());
    click(el, '.options button', 0); click(el, '.options button', 2); await flushMicrotasks();
    const [first, second] = http().match(`${URL}/answers`);
    second.flush({ position: 1, selectedPosition: 3 }); first.error(new ProgressEvent('error'), { status: 0 });
    await flushMicrotasks(); fixture.detectChanges();
    expect(el.querySelector('.options button.selected')?.textContent).toContain('Option 3');
    expect(el.querySelector('.savebar')?.textContent).toContain('Saved'); // the stale failure did not mark the newest choice failed
  });

  it('reopening continues at the first unanswered question', async () => {
    const { el } = await open(inProgress([q(1, { selectedPosition: 1 }), q(2, { selectedPosition: 2 }), q(3)]));
    expect(el.textContent).toContain('Stem 3'); expect(el.textContent).toContain('Question 3 of 3');
  });

  it('asks before submitting, counts skipped questions, and submits to the server', async () => {
    const { fixture, el } = await open(inProgress([q(1, { selectedPosition: 1 }), q(2), q(3)]));
    click(el, '.palette button', 2); fixture.detectChanges();
    click(el, '.nav button.primary'); fixture.detectChanges();
    expect(el.querySelector('.confirm')?.textContent).toContain('1 of 3 answered'); expect(el.querySelector('.confirm')?.textContent).toContain('2 unanswered');
    click(el, '.confirm .primary'); await flushMicrotasks();
    http().expectOne(`${URL}/submit`).flush(submitted); await flushMicrotasks(); fixture.detectChanges();
    expect(el.textContent).toContain('Practice complete'); expect(el.textContent).toContain('33.33%'); expect(el.textContent).toContain('+9 XP');
  });

  it('will not submit while a choice is still unsaved, and a failed submit keeps the session', async () => {
    const { fixture, el } = await open(inProgress());
    click(el, '.options button', 0); fixture.detectChanges(); await flushMicrotasks();
    click(el, '.palette button', 2); fixture.detectChanges(); click(el, '.nav button.primary'); fixture.detectChanges();
    expect(el.querySelector<HTMLButtonElement>('.confirm .primary')!.disabled).toBe(true);
    http().expectOne(`${URL}/answers`).flush({ position: 1, selectedPosition: 1 }); await flushMicrotasks(); fixture.detectChanges();
    const submit = el.querySelector<HTMLButtonElement>('.confirm .primary')!; expect(submit.disabled).toBe(false);
    submit.click(); await flushMicrotasks();
    http().expectOne(`${URL}/submit`).error(new ProgressEvent('error'), { status: 0 }); await flushMicrotasks(); fixture.detectChanges();
    expect(el.textContent).toContain('Your answers are safe'); expect(el.querySelector('.confirm')).not.toBeNull();
  });

  it('a submitted session shows the review with correct answers and explanations, and filters it', async () => {
    const { fixture, el } = await open(submitted);
    expect(el.textContent).toContain('Because one'); expect(el.querySelectorAll('.review > li').length).toBe(3);
    expect(el.querySelectorAll('.review li.right').length).toBe(1); expect(el.querySelectorAll('.review li.wrong').length).toBe(2);
    click(el, '.tabs button', 2); fixture.detectChanges(); // Skipped
    expect(el.querySelectorAll('.review > li').length).toBe(1); expect(el.textContent).toContain('Skipped');
  });

  it('saving a question from the review updates at once and rolls back if the server refuses', async () => {
    const { fixture, el } = await open(submitted);
    const save = () => text(el, '.review button.link', /Save this question|Saved/);
    save().click(); fixture.detectChanges(); await flushMicrotasks();
    expect(el.textContent).toContain('Remove from saved');
    http().expectOne(`${API_BASE_URL}/practice/bookmarks`).flush({ questionId: 101, bookmarked: true }, { status: 201, statusText: 'Created' });
    await flushMicrotasks(); fixture.detectChanges();
    text(el, '.review button.link', /Remove from saved/).click(); fixture.detectChanges(); await flushMicrotasks();
    http().expectOne(`${API_BASE_URL}/practice/bookmarks/101`).flush({ error: { code: 'X', message: 'Could not remove it.' } }, { status: 500, statusText: 'Server Error' });
    await flushMicrotasks(); fixture.detectChanges();
    expect(el.textContent).toContain('Could not remove it.'); expect(el.textContent).toContain('Remove from saved'); // rolled back to saved
  });

  it('shows a retryable error when the session cannot be loaded', async () => {
    const fixture = TestBed.createComponent(PracticeSessionPage); fixture.detectChanges();
    http().expectOne(URL).flush({ error: { code: 'NOT_FOUND', message: 'Practice session not found.' } }, { status: 404, statusText: 'Not Found' });
    await flushMicrotasks(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-error-state')).not.toBeNull(); expect(fixture.nativeElement.textContent).toContain('Practice session not found.');
  });
});
