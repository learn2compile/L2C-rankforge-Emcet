import { TestBed } from '@angular/core/testing';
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
  subjects: [{ code: 'math', name: 'Mathematics', questionsAvailable: 12, demoQuestionsAvailable: 0, topicsWithQuestions: 2 }, { code: 'physics', name: 'Physics', questionsAvailable: 0, demoQuestionsAvailable: 0, topicsWithQuestions: 0 }],
};
const subjectsText = (el: HTMLElement) => Array.from(el.querySelectorAll('.subject .status')).map((n) => n.textContent?.trim());

const demoBank = {
  questionBank: { questionsAvailable: 0, demoQuestionsAvailable: 30 },
  subjects: [{ code: 'math', name: 'Mathematics', questionsAvailable: 0, demoQuestionsAvailable: 10, topicsWithQuestions: 0 }, { code: 'physics', name: 'Physics', questionsAvailable: 0, demoQuestionsAvailable: 0, topicsWithQuestions: 0 }],
};

describe('PracticeHomePage', () => {
  beforeEach(() => { TestBed.configureTestingModule({ imports: [PracticeHomePage], providers: providersForApiSpec() }); signInTestUser(); });
  afterEach(() => { http().verify(); clearCsrfCookie(); });

  it('says practice is not open, shows real subject progress and offers no fake session controls', async () => {
    const fixture = TestBed.createComponent(PracticeHomePage);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-loading-state')).not.toBeNull();
    http().expectOne(`${API_BASE_URL}/syllabus/subjects`).flush(overview);
    http().expectOne(`${API_BASE_URL}/practice/overview`).flush(bank);
    await flushMicrotasks(); fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.notice')?.textContent).toContain('not open yet');
    expect(subjectsText(el)).toEqual(['12 verified questions in the bank', 'Practice questions: not available yet']);
    const subjects = Array.from(el.querySelectorAll('.subject'));
    expect(subjects.length).toBe(2);
    expect(subjects[0].textContent).toContain('2 of 5 topics studied');
    expect(subjects[0].querySelector('a.study')?.getAttribute('href')).toBe('/learn/subjects/math');
    expect(el.querySelectorAll('.modes .pill').length).toBe(3);
    expect(el.querySelectorAll('button').length).toBe(0);
  });

  it('still works when the question count cannot be loaded, and offers retry when the syllabus cannot', async () => {
    const fixture = TestBed.createComponent(PracticeHomePage);
    fixture.detectChanges();
    http().expectOne(`${API_BASE_URL}/practice/overview`).flush({}, { status: 500, statusText: 'Server Error' });
    http().expectOne(`${API_BASE_URL}/syllabus/subjects`).flush({}, { status: 0, statusText: 'Unknown' });
    await flushMicrotasks(); fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-error-state')).not.toBeNull();
    expect(el.querySelector('.notice')).not.toBeNull(); // the honest status is still shown
    el.querySelector<HTMLButtonElement>('app-error-state button')!.click();
    http().expectOne(`${API_BASE_URL}/syllabus/subjects`).flush(overview);
    await flushMicrotasks(); fixture.detectChanges();
    expect(el.querySelectorAll('.subject').length).toBe(2);
  });

  it('labels demo questions as demo, never as verified', async () => {
    const fixture = TestBed.createComponent(PracticeHomePage);
    fixture.detectChanges();
    http().expectOne(`${API_BASE_URL}/syllabus/subjects`).flush(overview);
    http().expectOne(`${API_BASE_URL}/practice/overview`).flush(demoBank);
    await flushMicrotasks(); fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(subjectsText(el)).toEqual(['10 demo questions in the bank', 'Practice questions: not available yet']);
    expect(el.textContent).toContain('Only demo questions are loaded');
    expect(subjectsText(el).join(' ')).not.toContain('verified');
  });
});
