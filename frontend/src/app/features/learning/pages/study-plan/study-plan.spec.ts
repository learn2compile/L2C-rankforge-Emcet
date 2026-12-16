import { TestBed } from '@angular/core/testing';
import { API_BASE_URL } from '../../../../core/config/api.config';
import { clearCsrfCookie, flushMicrotasks, http, providersForApiSpec, signInTestUser } from '../../../../core/testing/api-test-utils';
import { StudyPlan } from '../../models/study-plan.model';
import { StudyPlanComponent } from './study-plan';

const mission = (id: number, status: 'pending' | 'started' | 'completed', subjectCode: 'math' | 'physics' | 'chemistry') => ({
  id, kind: 'daily' as const, subjectCode, subject: subjectCode, title: `Mission ${id}`, description: 'Do the work.', duration: 30, questions: 15, xp: 40, status, completed: status === 'completed',
});
const plan = (over: Partial<StudyPlan> = {}): StudyPlan => ({
  exam: 'AP', targetYear: 2027, today: '2026-12-16',
  goals: { dailyMinutes: 180, dailyQuestions: 60 }, progress: { minutes: 30, questions: 15 },
  xp: { total: 620, level: 2, xpPerLevel: 500, xpIntoLevel: 120, xpToNextLevel: 380 }, streak: 3,
  missions: [mission(1, 'pending', 'math'), mission(2, 'started', 'physics'), mission(3, 'completed', 'chemistry')],
  bonus: { completedToday: 1, maxPerDay: 3, xp: 20, minutes: 15, questions: 5 },
  week: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((name, i) => ({ name, iso: `2026-12-1${4 + i}`, date: 14 + i, completed: i < 2, isToday: i === 2 })),
  stages: [{ key: 'foundation', title: 'Build Your Foundation', description: 'd', tasks: 18, done: 4, status: 'current' }, { key: 'core', title: 'Complete Core Concepts', description: 'd', tasks: 24, done: 0, status: 'locked' }],
  weeklyRhythm: [{ day: 'MON', subjectCode: 'math', subject: 'Maths', focus: 'Calculus' }],
  ...over,
});

describe('StudyPlanComponent', () => {
  beforeEach(() => { TestBed.configureTestingModule({ imports: [StudyPlanComponent], providers: providersForApiSpec() }); signInTestUser(); });
  afterEach(() => { http().verify(); clearCsrfCookie(); });

  async function render(response: StudyPlan = plan()) {
    const fixture = TestBed.createComponent(StudyPlanComponent);
    fixture.detectChanges();
    http().expectOne(`${API_BASE_URL}/study-plan`).flush({ plan: response });
    http().match(`${API_BASE_URL}/profile`).forEach((r) => r.flush({ profile: { exam: 'AP', targetYear: 2027 } }));
    await flushMicrotasks(); fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('shows a loading state first, then the plan from the API (no hardcoded numbers)', async () => {
    const fixture = TestBed.createComponent(StudyPlanComponent);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('app-loading-state')).not.toBeNull();
    http().expectOne(`${API_BASE_URL}/study-plan`).flush({ plan: plan() });
    http().match(`${API_BASE_URL}/profile`).forEach((r) => r.flush({ profile: { exam: 'AP', targetYear: 2027 } }));
    await flushMicrotasks(); fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Level 2');
    expect(text).toContain('620 XP');
    expect(text).toContain('380 XP to reach Level 3');
    expect(text).toContain('3 days');
    expect(text).toContain('Mission 1');
    expect(text).toContain('4/18 learning tasks');
    expect(text).not.toContain('function');
  });

  it('starts a pending mission via the API and shows the refreshed plan', async () => {
    const { fixture, el } = await render();
    const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('.mission-action'));
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Start mission →', '✓ Mark complete', '✓ Completed']);
    expect(buttons[2].disabled).toBe(true);
    buttons[0].click();
    await flushMicrotasks();
    const req = http().expectOne(`${API_BASE_URL}/study-plan/missions/1/start`);
    expect(req.request.method).toBe('POST');
    req.flush({ plan: plan({ missions: [mission(1, 'started', 'math'), mission(2, 'started', 'physics'), mission(3, 'completed', 'chemistry')] }) });
    await flushMicrotasks(); fixture.detectChanges();
    expect(Array.from(el.querySelectorAll('.mission-action')).map((b) => b.textContent?.trim())[0]).toBe('✓ Mark complete');
  });

  it('completes a started mission and takes XP from the server response', async () => {
    const { fixture, el } = await render();
    el.querySelectorAll<HTMLButtonElement>('.mission-action')[1].click();
    await flushMicrotasks();
    http().expectOne(`${API_BASE_URL}/study-plan/missions/2/complete`).flush({ plan: plan({ xp: { total: 660, level: 2, xpPerLevel: 500, xpIntoLevel: 160, xpToNextLevel: 340 }, missions: [mission(1, 'pending', 'math'), mission(2, 'completed', 'physics'), mission(3, 'completed', 'chemistry')] }) });
    await flushMicrotasks(); fixture.detectChanges();
    expect(el.textContent).toContain('660 XP');
    expect(el.textContent).toContain('2/3 DONE');
  });

  it('shows the server message when an action fails and keeps the old plan', async () => {
    const { fixture, el } = await render();
    el.querySelectorAll<HTMLButtonElement>('.mission-action')[0].click();
    await flushMicrotasks();
    http().expectOne(`${API_BASE_URL}/study-plan/missions/1/start`).flush({ error: { code: 'MISSION_EXPIRED', message: 'This mission belongs to an earlier day.' } }, { status: 409, statusText: 'Conflict' });
    await flushMicrotasks(); fixture.detectChanges();
    expect(el.querySelector('.plan-notice')?.textContent).toContain('earlier day');
    expect(el.textContent).toContain('620 XP');
  });

  it('shows an error state with retry when the plan cannot load', async () => {
    const fixture = TestBed.createComponent(StudyPlanComponent);
    fixture.detectChanges();
    http().expectOne(`${API_BASE_URL}/study-plan`).flush({ error: { message: 'Down for maintenance.' } }, { status: 503, statusText: 'Unavailable' });
    http().match(`${API_BASE_URL}/profile`).forEach((r) => r.flush({ profile: { exam: 'AP', targetYear: 2027 } }));
    await flushMicrotasks(); fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-error-state')?.textContent).toContain('Down for maintenance.');
    el.querySelector<HTMLButtonElement>('app-error-state button')!.click();
    await flushMicrotasks();
    http().expectOne(`${API_BASE_URL}/study-plan`).flush({ plan: plan() });
    await flushMicrotasks(); fixture.detectChanges();
    expect(el.textContent).toContain('Level 2');
  });

  it('disables the bonus button once the daily cap is reached', async () => {
    const { el } = await render(plan({ bonus: { completedToday: 3, maxPerDay: 3, xp: 20, minutes: 15, questions: 5 } }));
    expect(el.querySelector<HTMLButtonElement>('.bonus-mission button')?.disabled).toBe(true);
  });
});
