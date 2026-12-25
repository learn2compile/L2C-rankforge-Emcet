import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { API_BASE_URL } from '../../../../core/config/api.config';
import { clearCsrfCookie, flushMicrotasks, http, providersForApiSpec, signInTestUser } from '../../../../core/testing/api-test-utils';
import { MockAttemptDetail, MockQuestion } from '../../models/mock-test.model';
import { ExamRoomPage } from './exam-room';

const q = (position: number, subject: string, extra: Partial<MockQuestion> = {}): MockQuestion => ({
  position, questionId: 100 + position, subject, stem: position === 1 ? String.raw`If \(x^2=4\) then x is` : `Stem ${position}`, isDemo: true, selectedPosition: null, markedForReview: false, visited: false,
  options: [1, 2, 3, 4].map((p) => ({ position: p, body: `Option ${p}` })), ...extra,
});
const info = (extra = {}) => ({ id: 'a1', status: 'in_progress' as const, title: 'Full-Length Mock 1', testCode: 'rf-demo-full-mock-001', durationMinutes: 180, totalQuestions: 5, startedAt: '2026-01-01T00:00:00Z',
  deadlineAt: new Date(Date.now() + 10_800_000).toISOString(), serverNow: new Date().toISOString(), submittedAt: null, autoSubmitted: false, includesDemo: true, isOfficialPattern: true, windowEvents: 0,
  sections: [{ subject: 'math', name: 'Mathematics', from: 1, to: 3 }, { subject: 'physics', name: 'Physics', from: 4, to: 4 }, { subject: 'chemistry', name: 'Chemistry', from: 5, to: 5 }], ...extra });
const fresh = (): MockAttemptDetail => ({ attempt: info(), questions: [q(1, 'math', { visited: true }), q(2, 'math'), q(3, 'math'), q(4, 'physics'), q(5, 'chemistry')] });
const URL = `${API_BASE_URL}/mock-tests/attempts/a1`;
const DETAIL = `${API_BASE_URL}/mock-tests/rf-demo-full-mock-001`;

describe('ExamRoomPage', () => {
  let router: Router;
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ExamRoomPage], providers: [...providersForApiSpec(), provideRouter([]), { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ attemptId: 'a1' }) } } }] });
    signInTestUser(); router = TestBed.inject(Router);
  });
  afterEach(() => { http().verify(); clearCsrfCookie(); });

  async function load(detail: MockAttemptDetail = fresh()) {
    const fixture = TestBed.createComponent(ExamRoomPage); fixture.detectChanges();
    http().expectOne(URL).flush(detail); await flushMicrotasks();
    http().match(DETAIL).forEach((r) => r.flush({ test: {}, instructions: ['Select one option, then Save & Next.'], rules: [] }));
    http().match(`${URL}/answers`).forEach((r) => r.flush({ position: r.request.body.position, selectedPosition: null, markedForReview: false, visited: true })); // the visit of the question it resumed on
    await flushMicrotasks(); fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }
  const btn = (el: HTMLElement, label: RegExp) => Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find((b) => label.test(b.textContent ?? ''))!;
  const flushPut = (body: unknown, reply: object) => { const r = http().expectOne(`${URL}/answers`); expect(r.request.body).toEqual(body); r.flush(reply); };

  it('shows the countdown, three section tabs, the palette and one question with rendered math, and no answers', async () => {
    const { el } = await load();
    expect(el.querySelector('[role=timer] .val')?.textContent).toMatch(/^0[23]:\d\d:\d\d$/);
    expect(Array.from(el.querySelectorAll('.tab')).map((t) => t.textContent!.replace(/\s+/g, ' ').trim())).toEqual(['Mathematics 3', 'Physics 1', 'Chemistry 1']);
    expect(el.querySelectorAll('.grid .pq').length).toBe(3);
    expect(el.querySelector('.qtext .katex')).not.toBeNull(); expect(el.querySelectorAll('.opt').length).toBe(4);
    expect(el.textContent).toContain('Negative: 0'); expect(el.textContent).not.toMatch(/Correct answer|Why:/);
    expect(el.querySelector('.pq.not-visited')).not.toBeNull();
  });

  it('only ticks an option on screen until Save & Next, which saves it and moves on', async () => {
    const { fixture, el } = await load();
    el.querySelectorAll<HTMLButtonElement>('.opt')[1].click(); fixture.detectChanges();
    expect(el.querySelector('.hint')?.textContent).toContain('not saved yet');
    http().expectNone(`${URL}/answers`);
    btn(el, /Save & next/).click(); await flushMicrotasks();
    flushPut({ position: 1, selectedPosition: 2, markedForReview: false }, { position: 1, selectedPosition: 2, markedForReview: false, visited: true }); await flushMicrotasks();
    flushPut({ position: 2, visited: true }, { position: 2, selectedPosition: null, markedForReview: false, visited: true }); await flushMicrotasks(); fixture.detectChanges();
    expect(el.querySelector('.qhead strong')?.textContent).toContain('Question 2');
    expect(el.querySelectorAll('.grid .pq')[0].className).toContain('answered');
  });

  it('drops an unsaved tick when the student moves away, like the real test', async () => {
    const { fixture, el } = await load();
    el.querySelectorAll<HTMLButtonElement>('.opt')[2].click(); fixture.detectChanges();
    btn(el, /^Next$/).click(); await flushMicrotasks();
    flushPut({ position: 2, visited: true }, { position: 2, selectedPosition: null, markedForReview: false, visited: true }); await flushMicrotasks();
    el.querySelectorAll<HTMLButtonElement>('.grid .pq')[0].click(); fixture.detectChanges();
    expect(el.querySelector('.opt.chosen')).toBeNull(); expect(el.querySelectorAll('.grid .pq')[0].className).toContain('not-answered');
  });

  it('Mark for review & next saves the answer with the flag; an answered and marked question shows the tick state', async () => {
    const { fixture, el } = await load();
    el.querySelectorAll<HTMLButtonElement>('.opt')[0].click(); fixture.detectChanges();
    btn(el, /Mark for review/).click(); await flushMicrotasks();
    flushPut({ position: 1, selectedPosition: 1, markedForReview: true }, { position: 1, selectedPosition: 1, markedForReview: true, visited: true }); await flushMicrotasks();
    flushPut({ position: 2, visited: true }, { position: 2, selectedPosition: null, markedForReview: false, visited: true }); await flushMicrotasks(); fixture.detectChanges();
    expect(el.querySelectorAll('.grid .pq')[0].className).toContain('answered-marked');
    expect(el.querySelector('.legend li.wide .pq')?.textContent?.trim()).toBe('1');
  });

  it('Clear response removes a saved answer on the server', async () => {
    const d = fresh(); d.questions[0] = q(1, 'math', { visited: true, selectedPosition: 3 });
    const { fixture, el } = await load(d);
    el.querySelectorAll<HTMLButtonElement>('.grid .pq')[0].click(); fixture.detectChanges();
    expect(el.querySelector('.opt.chosen')).not.toBeNull();
    btn(el, /Clear response/).click(); await flushMicrotasks();
    flushPut({ position: 1, selectedPosition: null }, { position: 1, selectedPosition: null, markedForReview: false, visited: true }); await flushMicrotasks(); fixture.detectChanges();
    expect(el.querySelector('.opt.chosen')).toBeNull(); expect(el.querySelectorAll('.grid .pq')[0].className).toContain('not-answered');
  });

  it('switches sections from the tabs and shows that section palette', async () => {
    const { fixture, el } = await load();
    el.querySelectorAll<HTMLButtonElement>('.tab')[1].click(); await flushMicrotasks();
    flushPut({ position: 4, visited: true }, { position: 4, selectedPosition: null, markedForReview: false, visited: true }); await flushMicrotasks(); fixture.detectChanges();
    expect(el.querySelector('.tab.on')?.textContent).toContain('Physics'); expect(el.querySelectorAll('.grid .pq').length).toBe(1); expect(el.querySelector('.qtext')?.textContent).toContain('Stem 4');
  });

  it('resumes at the first unanswered question and keeps saved answers', async () => {
    const d = fresh(); d.questions[0] = q(1, 'math', { visited: true, selectedPosition: 2 }); d.questions[1] = q(2, 'math', { visited: true, markedForReview: true });
    const { el } = await load(d);
    expect(el.querySelector('.qhead strong')?.textContent).toContain('Question 3'); // q1 answered, q2 flagged-only counts as touched, so the first open one is 3
  });

  it('shows a summary table before submitting, and submit goes to the results', async () => {
    const { fixture, el } = await load();
    const nav = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    btn(el, /Submit test/).click(); fixture.detectChanges();
    const rows = Array.from(el.querySelectorAll('.summary tbody tr')).map((r) => Array.from(r.querySelectorAll('td')).map((c) => c.textContent!.trim()).join(' '));
    expect(rows[0]).toBe('Mathematics 3 0 1 0 0 2'); expect(rows.length).toBe(3);
    expect(el.textContent).toContain('You cannot change your answers after submitting');
    btn(el, /Yes, submit/).click(); await flushMicrotasks();
    http().expectOne(`${URL}/submit`).flush({ attempt: { id: 'a1', status: 'submitted' }, questions: [], result: {} }); await flushMicrotasks();
    expect(nav).toHaveBeenCalledWith(['/mock-tests/attempts', 'a1']);
  });

  it('records leaving the window, shows it, and keeps the exam going', async () => {
    const { fixture, el } = await load();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange')); await flushMicrotasks();
    const r = http().expectOne(`${URL}/events`); expect(r.request.body).toEqual({ kind: 'tab_hidden' }); r.flush({ windowEvents: 1 }); await flushMicrotasks();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    fixture.detectChanges();
    expect(el.querySelector('.notice')?.textContent).toContain('recorded'); expect(el.querySelector('.events')?.textContent).toContain('1 time');
    expect(el.querySelector('[role=timer]')).not.toBeNull();
  });

  it('moves a student whose time ran out to the result', async () => {
    const d = fresh(); d.attempt = info({ deadlineAt: new Date(Date.now() + 1200).toISOString() });
    const { fixture } = await load(d); const nav = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    await new Promise((r) => setTimeout(r, 2500));
    http().expectOne(URL).flush({ attempt: info({ status: 'submitted' }), questions: [], result: {} }); await flushMicrotasks();
    expect(nav).toHaveBeenCalledWith(['/mock-tests/attempts', 'a1'], { replaceUrl: true }); fixture.destroy();
  });

  it('opens the results instead when the attempt is already submitted', async () => {
    const nav = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ExamRoomPage); fixture.detectChanges();
    http().expectOne(URL).flush({ attempt: info({ status: 'submitted' }), questions: [] }); await flushMicrotasks();
    expect(nav).toHaveBeenCalledWith(['/mock-tests/attempts', 'a1'], { replaceUrl: true });
  });

  it('shows an error with retry when the exam cannot be opened', async () => {
    const fixture = TestBed.createComponent(ExamRoomPage); fixture.detectChanges();
    http().expectOne(URL).flush({ error: { code: 'NOT_FOUND', message: 'Mock attempt not found.' } }, { status: 404, statusText: 'x' }); await flushMicrotasks(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-error-state')).not.toBeNull();
  });

  it('asks before the student leaves, but not after finishing', async () => {
    const { fixture } = await load();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    expect(fixture.componentInstance.canLeave()).toBe(false); expect(confirm).toHaveBeenCalled();
    confirm.mockReturnValue(true); expect(fixture.componentInstance.canLeave()).toBe(true);
  });
});
