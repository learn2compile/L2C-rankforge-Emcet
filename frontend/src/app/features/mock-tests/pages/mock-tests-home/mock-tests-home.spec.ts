import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { API_BASE_URL } from '../../../../core/config/api.config';
import { clearCsrfCookie, flushMicrotasks, http, providersForApiSpec, signInTestUser } from '../../../../core/testing/api-test-utils';
import { MockTestSummary } from '../../models/mock-test.model';
import { MockTestsHomePage } from './mock-tests-home';

const test = (extra: Partial<MockTestSummary> = {}): MockTestSummary => ({
  code: 'rf-demo-mock-001', title: 'RankForge Demo Mock Test 1', exam: 'ANY', durationMinutes: 60, marksCorrect: 1, marksIncorrect: 0, totalQuestions: 30, isOfficialPattern: false,
  usesDemoQuestions: true, description: 'A short demo.', testType: 'DEVELOPMENT_DEMO', startable: true, unavailableReason: null, openAttempt: null, lastResult: null,
  sections: [{ subject: 'math', name: 'Mathematics', questions: 10, available: 10 }, { subject: 'physics', name: 'Physics', questions: 10, available: 10 }], ...extra,
});

describe('MockTestsHomePage', () => {
  beforeEach(() => { TestBed.configureTestingModule({ imports: [MockTestsHomePage], providers: [...providersForApiSpec(), provideRouter([])] }); signInTestUser(); });
  afterEach(() => { http().verify(); clearCsrfCookie(); });

  async function open(tests: MockTestSummary[]) {
    const fixture = TestBed.createComponent(MockTestsHomePage); fixture.detectChanges();
    http().expectOne(`${API_BASE_URL}/mock-tests`).flush({ tests }); await flushMicrotasks(); fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('lists the tests the server returns, labelled as demo and not official', async () => {
    const el = await open([test()]);
    const card = el.querySelector('.test')!;
    expect(card.textContent).toContain('RankForge Demo Mock Test 1'); expect(card.textContent).toContain('30'); expect(card.textContent).toContain('60 min');
    expect(card.textContent).toContain('Demo'); expect(card.textContent).toContain('Not the official pattern'); expect(card.textContent).toContain('no negative marking');
    expect(card.querySelector('a.btn')?.getAttribute('href')).toBe('/mock-tests/rf-demo-mock-001');
  });
  it('shows negative marking, a resume link and the last score when they exist', async () => {
    const el = await open([test({ marksIncorrect: 0.25, openAttempt: { id: 'a1', deadlineAt: '2026-01-01T00:00:00Z' }, lastResult: { attemptId: 'a0', score: 12.5, maxScore: 30, submittedAt: '2026-01-01T00:00:00Z' } })]);
    expect(el.textContent).toContain('−0.25 wrong'); expect(el.textContent).toContain('12.5 / 30');
    expect(el.querySelector('a.btn')?.getAttribute('href')).toBe('/exam/a1');
  });
  it('does not offer to start a test that is not ready and says why', async () => {
    const el = await open([test({ startable: false, unavailableReason: 'Physics: 8 of 10 questions of this paper are available.' })]);
    expect(el.querySelector('a.btn')).toBeNull(); expect(el.querySelector('.unavailable')?.textContent).toContain('8 of 10');
  });
  it('shows an honest empty state when no test exists', async () => {
    const el = await open([]);
    expect(el.textContent).toContain('No mock tests yet'); expect(el.querySelector('.test')).toBeNull();
  });
  it('shows an error with retry when loading fails', async () => {
    const fixture = TestBed.createComponent(MockTestsHomePage); fixture.detectChanges();
    http().expectOne(`${API_BASE_URL}/mock-tests`).flush({ error: { code: 'SERVER_ERROR', message: 'Boom' } }, { status: 500, statusText: 'x' });
    await flushMicrotasks(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-error-state')).not.toBeNull();
  });
});
