import { TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { API_BASE_URL } from '../../../../core/config/api.config';
import { clearCsrfCookie, flushMicrotasks, http, providersForApiSpec, signInTestUser } from '../../../../core/testing/api-test-utils';
import { StudyPlan } from '../../models/study-plan.model';
import { SyllabusOverview } from '../../models/syllabus.model';
import { LearnHomePage } from './learn-home';

const subject = (code: 'math' | 'physics' | 'chemistry', name: string, done: number, inProgress: number, next: string | null) => ({
  code, name, chaptersTotal: 3, topicsTotal: 5, topicsCompleted: done, topicsInProgress: inProgress, progressPercent: done * 20,
  nextTopic: next ? { id: 1, name: next, chapter: 'Chapter X' } : null,
});
const overview = (subjects = [subject('math', 'Mathematics', 2, 0, 'Matrices'), subject('physics', 'Physics', 1, 1, 'Laws of motion'), subject('chemistry', 'Chemistry', 0, 0, 'Atomic structure')]): SyllabusOverview =>
  ({ subjects, overall: { topicsTotal: 15, topicsCompleted: 3, progressPercent: 20 } });
const plan = (): StudyPlan => ({
  exam: 'AP', targetYear: 2027, today: '2026-12-16', goals: { dailyMinutes: 180, dailyQuestions: 60 }, progress: { minutes: 90, questions: 15 },
  xp: { total: 620, level: 2, xpPerLevel: 500, xpIntoLevel: 120, xpToNextLevel: 380 }, streak: 1,
  missions: [
    { id: 1, kind: 'daily', subjectCode: 'chemistry', subject: 'Chemistry', title: 'm', description: 'd', duration: 30, questions: 10, xp: 40, status: 'pending', completed: false },
    { id: 2, kind: 'daily', subjectCode: 'math', subject: 'Maths', title: 'm', description: 'd', duration: 30, questions: 10, xp: 40, status: 'completed', completed: true },
  ],
  bonus: { completedToday: 0, maxPerDay: 3, xp: 20, minutes: 15, questions: 5 }, week: [], stages: [], weeklyRhythm: [],
});

describe('LearnHomePage', () => {
  beforeEach(() => { TestBed.configureTestingModule({ imports: [LearnHomePage], providers: providersForApiSpec() }); signInTestUser(); });
  afterEach(() => { http().verify(); clearCsrfCookie(); });

  async function render(syllabus: () => unknown, studyPlan: () => unknown) {
    const fixture = TestBed.createComponent(LearnHomePage);
    fixture.detectChanges();
    const s = http().expectOne(`${API_BASE_URL}/syllabus/subjects`); const p = http().expectOne(`${API_BASE_URL}/study-plan`);
    const reply = (r: TestRequest, v: unknown) => (v instanceof Error ? r.flush({}, { status: 0, statusText: 'Unknown' }) : r.flush(v as object));
    reply(s, syllabus()); reply(p, studyPlan());
    await flushMicrotasks(); fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('resumes the subject that has a topic in progress and shows real plan numbers', async () => {
    const el = await render(() => overview(), () => ({ plan: plan() }));
    const resume = el.querySelector('.resume')!;
    expect(resume.textContent).toContain('Continue learning');
    expect(resume.textContent).toContain('Laws of motion');
    expect(resume.querySelector('a')?.getAttribute('href')).toBe('/learn/subjects/physics');
    expect(el.querySelector('.stats')?.textContent).toContain('1 / 2');
    expect(el.textContent).toContain('90 / 180 min');
    expect(el.querySelectorAll('.subjects li').length).toBe(3);
  });

  it('falls back to the subject of an unfinished mission when nothing is in progress', async () => {
    const o = overview([subject('math', 'Mathematics', 2, 0, 'Matrices'), subject('chemistry', 'Chemistry', 0, 0, 'Atomic structure')]);
    const el = await render(() => o, () => ({ plan: plan() }));
    expect(el.querySelector('.resume')?.textContent).toContain('Start learning');
    expect(el.querySelector('.resume')?.textContent).toContain('Atomic structure');
  });

  it('shows a completion message when every topic is done', async () => {
    const el = await render(() => overview([subject('math', 'Mathematics', 5, 0, null)]), () => ({ plan: plan() }));
    expect(el.querySelector('.resume.done')).not.toBeNull();
  });

  it('keeps the syllabus visible when only the study plan fails, and offers a retry', async () => {
    const el = await render(() => overview(), () => new Error('x'));
    expect(el.querySelectorAll('.subjects li').length).toBe(3);
    expect(el.querySelector('app-error-state')?.textContent).toContain('Could not connect');
    el.querySelector<HTMLButtonElement>('app-error-state button')!.click();
    http().expectOne(`${API_BASE_URL}/study-plan`).flush({ plan: plan() });
  });
});
