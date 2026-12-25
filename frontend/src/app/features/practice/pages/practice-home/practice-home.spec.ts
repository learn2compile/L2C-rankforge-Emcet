import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { API_BASE_URL } from '../../../../core/config/api.config';
import { clearCsrfCookie, flushMicrotasks, http, providersForApiSpec, signInTestUser } from '../../../../core/testing/api-test-utils';
import { SyllabusOverview } from '../../../learning/models/syllabus.model';
import { PracticeHomePage } from './practice-home';

const overview: SyllabusOverview = {
  overall: { topicsTotal: 10, topicsCompleted: 2, progressPercent: 20 },
  subjects: [
    { code: 'math', name: 'Mathematics', chaptersTotal: 3, topicsTotal: 5, topicsCompleted: 2, topicsInProgress: 0, progressPercent: 40, nextTopic: null },
    { code: 'physics', name: 'Physics', chaptersTotal: 4, topicsTotal: 5, topicsCompleted: 0, topicsInProgress: 0, progressPercent: 0, nextTopic: null },
  ],
};

const bank = {
  questionBank: { questionsAvailable: 12, demoQuestionsAvailable: 0 },
  subjects: [{ code: 'math', name: 'Mathematics', questionsAvailable: 12, demoQuestionsAvailable: 0, topicsWithQuestions: 2, chapters: [{ id: 7, code: 'M04', name: 'Complex Numbers', questionsAvailable: 12, demoQuestionsAvailable: 0 }] }, { code: 'physics', name: 'Physics', questionsAvailable: 0, demoQuestionsAvailable: 0, topicsWithQuestions: 0, chapters: [] }],
};
const subjectsText = (el: HTMLElement) => Array.from(el.querySelectorAll('.subject .status')).map((n) => n.textContent?.trim());

const demoBank = {
  questionBank: { questionsAvailable: 0, demoQuestionsAvailable: 30 },
  subjects: [{ code: 'math', name: 'Mathematics', questionsAvailable: 0, demoQuestionsAvailable: 10, topicsWithQuestions: 0, chapters: [] }, { code: 'physics', name: 'Physics', questionsAvailable: 0, demoQuestionsAvailable: 0, topicsWithQuestions: 0, chapters: [] }],
};

const emptyHistory = { page: 1, limit: 30, total: 0, sessions: [] };
const HISTORY = `${API_BASE_URL}/practice/history?limit=30`;

describe('PracticeHomePage', () => {
  beforeEach(() => { TestBed.configureTestingModule({ imports: [PracticeHomePage], providers: providersForApiSpec([{ path: '**', children: [] }]) }); signInTestUser(); });
  afterEach(() => { http().verify(); clearCsrfCookie(); });

  async function open(bankData: object, history: object = emptyHistory, syllabus: object = overview) {
    const fixture = TestBed.createComponent(PracticeHomePage);
    fixture.detectChanges();
    http().expectOne(`${API_BASE_URL}/syllabus/subjects`).flush(syllabus);
    http().expectOne(`${API_BASE_URL}/practice/overview`).flush(bankData);
    http().expectOne(HISTORY).flush(history);
    await flushMicrotasks(); fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('shows real subject progress and a start form built from the real question bank', async () => {
    const { el } = await open(bank);
    expect(subjectsText(el)).toEqual(['12 verified questions in the bank', 'Practice questions: not available yet']);
    expect(el.querySelectorAll('.subject').length).toBe(2);
    expect(el.querySelector('a.study')?.getAttribute('href')).toBe('/learn/subjects/math');
    const options = Array.from(el.querySelectorAll('.start select')[0].querySelectorAll('option')).map((o) => o.textContent?.trim());
    expect(options).toEqual(['All subjects', 'Mathematics']); // physics has no questions, so it is not offered
    expect(el.querySelector('.check')).toBeNull(); // no demo questions, so no demo choice
  });

  it('starts a session with the chosen options and opens it', async () => {
    const { fixture, el } = await open(bank);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const selects = el.querySelectorAll<HTMLSelectElement>('.start select');
    selects[0].value = 'math'; selects[0].dispatchEvent(new Event('change'));
    selects[1].value = '15'; selects[1].dispatchEvent(new Event('change'));
    selects[2].value = 'hard'; selects[2].dispatchEvent(new Event('change'));
    el.querySelector<HTMLButtonElement>('button.go')!.click(); await flushMicrotasks();
    const req = http().expectOne(`${API_BASE_URL}/practice/sessions`);
    expect(req.request.body).toEqual({ count: 15, subject: 'math', difficulty: 'hard' });
    req.flush({ session: { id: 's1' }, questions: [] }, { status: 201, statusText: 'Created' });
    await flushMicrotasks(); fixture.detectChanges();
    expect(navigate).toHaveBeenCalledWith(['/practice/sessions', 's1']);
  });

  it('offers the chapters of the chosen subject and sends the chosen chapter', async () => {
    const { fixture, el } = await open(bank);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const subject = el.querySelectorAll<HTMLSelectElement>('.start select')[0];
    subject.value = 'math'; subject.dispatchEvent(new Event('change')); fixture.detectChanges();
    const selects = el.querySelectorAll<HTMLSelectElement>('.start select');
    const chapter = selects[1];
    expect(Array.from(chapter.querySelectorAll('option')).map((o) => o.textContent?.trim())).toEqual(['All chapters', 'M04 · Complex Numbers (12)']);
    chapter.value = '7'; chapter.dispatchEvent(new Event('change')); fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('button.go')!.click(); await flushMicrotasks();
    const req = http().expectOne(`${API_BASE_URL}/practice/sessions`);
    expect(req.request.body).toEqual({ count: 10, subject: 'math', chapterId: 7 });
    req.flush({ session: { id: 's2' }, questions: [] }, { status: 201, statusText: 'Created' });
    await flushMicrotasks();
  });

  it('shows the server message when no questions match and keeps the form usable', async () => {
    const { fixture, el } = await open(bank);
    el.querySelector<HTMLButtonElement>('button.go')!.click(); await flushMicrotasks();
    http().expectOne(`${API_BASE_URL}/practice/sessions`).flush({ error: { code: 'NO_QUESTIONS_AVAILABLE', message: 'No verified questions match these options yet.' } }, { status: 409, statusText: 'Conflict' });
    await flushMicrotasks(); fixture.detectChanges();
    expect(el.textContent).toContain('No verified questions match these options yet.');
    expect(el.querySelector<HTMLButtonElement>('button.go')!.disabled).toBe(false);
  });

  it('offers to resume an unfinished session', async () => {
    const { el } = await open(bank, { ...emptyHistory, total: 1, sessions: [{ id: 'open1', status: 'in_progress', totalQuestions: 10, startedAt: '2026-12-01T00:00:00Z', submittedAt: null, correct: null, scorePercent: null, includesDemo: false, subject: { code: 'math', name: 'Mathematics' }, topic: null }] });
    expect(el.textContent).toContain('unfinished session');
    expect(el.querySelector('a[href="/practice/sessions/open1"]')).not.toBeNull();
  });

  it('says plainly when there is nothing to practise and offers no start button', async () => {
    const { el } = await open({ questionBank: { questionsAvailable: 0, demoQuestionsAvailable: 0 }, subjects: bank.subjects.map((s) => ({ ...s, questionsAvailable: 0 })) });
    expect(el.textContent).toContain('No practice questions yet'); expect(el.querySelector('button.go')).toBeNull();
  });

  it('offers demo questions only as an explicit, labelled choice, and never counts them as verified', async () => {
    const { el } = await open(demoBank);
    expect(subjectsText(el)).toEqual(['10 demo questions in the bank', 'Practice questions: not available yet']);
    expect(el.textContent).toContain('Only demo questions are loaded');
    expect(el.querySelector('.check')?.textContent).toContain('not exam material');
    expect(subjectsText(el).join(' ')).not.toContain('verified');
  });

  it('ticks the demo box when only demo questions exist, sends includeDemo, and lets the student untick it', async () => {
    const { fixture, el } = await open(demoBank);
    const box = el.querySelector('.check input') as HTMLInputElement;
    expect(box.checked).toBe(true);
    (el.querySelector('button.go') as HTMLButtonElement).click(); await flushMicrotasks();
    const req = http().expectOne(`${API_BASE_URL}/practice/sessions`);
    expect(req.request.body.includeDemo).toBe(true);
    req.flush({ error: { code: 'X', message: 'stop' } }, { status: 500, statusText: 'x' });
    await flushMicrotasks(); fixture.detectChanges();
    box.checked = false; box.dispatchEvent(new Event('change')); fixture.detectChanges();
    expect((el.querySelector('.check input') as HTMLInputElement).checked).toBe(false);
  });

  it('still shows subjects when the question bank cannot load, with a retry for it', async () => {
    const fixture = TestBed.createComponent(PracticeHomePage);
    fixture.detectChanges();
    http().expectOne(`${API_BASE_URL}/syllabus/subjects`).flush(overview);
    http().expectOne(`${API_BASE_URL}/practice/overview`).flush({}, { status: 500, statusText: 'Server Error' });
    http().expectOne(HISTORY).flush(emptyHistory);
    await flushMicrotasks(); fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.subject').length).toBe(2);
    expect(el.querySelector('.start app-error-state')).not.toBeNull();
    expect(el.querySelector('button.go')).toBeNull();
  });
});
