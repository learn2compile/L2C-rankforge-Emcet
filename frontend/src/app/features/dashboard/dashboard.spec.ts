import { TestBed } from '@angular/core/testing';
import { API_BASE_URL } from '../../core/config/api.config';
import { clearCsrfCookie, flushMicrotasks, http, providersForApiSpec, signInTestUser } from '../../core/testing/api-test-utils';
import { Dashboard as DashboardModel } from './dashboard.model';
import { Dashboard } from './dashboard';

const URL = `${API_BASE_URL}/dashboard`;
const week = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((name, i) => ({ name, iso: `2026-12-${21 + i}`, date: 21 + i, completed: false, isToday: i === 2 }));

const fresh: DashboardModel = {
  student: { firstName: 'Asha' }, exam: 'AP', targetYear: 2027, today: '2026-12-23',
  xp: { total: 0, level: 1, xpPerLevel: 500, xpIntoLevel: 0, xpToNextLevel: 500 }, streak: 0, week,
  goals: { dailyMinutes: 180, dailyQuestions: 60 }, todayProgress: { minutes: 0, questions: 0 },
  missions: { pending: 3, completed: 0, items: [
    { id: 1, subjectCode: 'math', subject: 'Mathematics', title: 'Limits warm-up', description: 'd', duration: 20, questions: 10, xp: 35, status: 'pending', completed: false },
    { id: 2, subjectCode: 'physics', subject: 'Physics', title: 'Motion', description: 'd', duration: 20, questions: 10, xp: 35, status: 'pending', completed: false },
    { id: 3, subjectCode: 'chemistry', subject: 'Chemistry', title: 'Atoms', description: 'd', duration: 20, questions: 10, xp: 35, status: 'pending', completed: false } ] },
  stats: { questionsAnswered: 0, practiceSessions: 0, accuracyPercent: null, accuracyNeedsAnswers: 10, minutesThisWeek: 0, questionsThisWeek: 0, topicsCompleted: 0, topicsTotal: 12 },
  subjects: [{ code: 'math', name: 'Mathematics', topicsCompleted: 0, topicsTotal: 4, progressPercent: 0, answered: 0, accuracyPercent: null, nextTopic: { id: 1, name: 'Limits', chapter: 'Calculus' } }],
  continueLearning: null, recommendation: null, lastPractice: null,
  milestones: [{ code: 'streak-5', title: 'On a roll', description: 'Build a 5-day study streak', current: 0, target: 5, reached: false }],
  nextAction: { kind: 'missions', label: "Finish today's missions", route: '/learn/study-plan' }, mockTests: { available: false },
};

describe('Dashboard', () => {
  beforeEach(() => { TestBed.configureTestingModule({ imports: [Dashboard], providers: providersForApiSpec([{ path: '**', children: [] }]) }); signInTestUser(); });
  afterEach(() => { http().verify(); clearCsrfCookie(); });

  async function open(body: DashboardModel | null, failure = false) {
    const fixture = TestBed.createComponent(Dashboard);
    fixture.detectChanges();
    const req = http().expectOne(URL);
    if (failure) req.flush({ error: { code: 'SERVER', message: 'down' } }, { status: 500, statusText: 'x' }); else req.flush({ dashboard: body });
    await flushMicrotasks(); fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows a loading state before the server answers', () => {
    const fixture = TestBed.createComponent(Dashboard);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-loading-state')).toBeTruthy();
    http().expectOne(URL).flush({ dashboard: fresh });
  });

  it('shows zeros and honest empty states for a new student, with no sample numbers', async () => {
    const el = await open(fresh);
    const text = el.textContent ?? '';
    expect(text).toContain('Asha');
    expect(text).toContain('Accuracy shows after 10 answers');
    expect(text).toContain('No recommendation yet');
    expect(text).toContain('Mock tests are not open yet');
    expect(text).not.toContain('680');
    expect(text).not.toContain('Preview data');
    expect(el.querySelectorAll('.mission-item').length).toBe(3);
  });

  it('has no control that awards XP in the browser', async () => {
    const el = await open(fresh);
    expect(el.querySelector('button.mission-button')).toBeNull();
    expect(Array.from(el.querySelectorAll('a.mission-button')).every((a) => a.getAttribute('href') === '/learn/study-plan')).toBe(true);
  });

  it('shows real accuracy, recommendation and the continue card when the server reports them', async () => {
    const el = await open({ ...fresh, xp: { total: 120, level: 1, xpPerLevel: 500, xpIntoLevel: 120, xpToNextLevel: 380 }, streak: 2,
      stats: { ...fresh.stats, questionsAnswered: 24, accuracyPercent: 61 },
      subjects: [{ ...fresh.subjects[0], answered: 24, accuracyPercent: 61 }],
      recommendation: { subjectCode: 'math', subjectName: 'Mathematics', accuracyPercent: 61, questions: 10, reason: 'Your accuracy in Mathematics is 61% over 24 answered questions.' },
      continueLearning: { id: 7, name: 'Limits', chapter: 'Calculus', subjectCode: 'math', subjectName: 'Mathematics' } });
    const text = el.textContent ?? '';
    expect(text).toContain('120');
    expect(text).toContain('61% accuracy');
    expect(text).toContain('Strengthen Mathematics');
    expect(el.querySelector('a[href="/learn/topics/7"]')).toBeTruthy();
  });

  it('shows an error with a retry that reloads', async () => {
    const el = await open(null, true);
    expect(el.querySelector('app-error-state')).toBeTruthy();
    (el.querySelector('app-error-state button') as HTMLButtonElement).click();
    http().expectOne(URL).flush({ dashboard: fresh });
    await flushMicrotasks();
  });
});
