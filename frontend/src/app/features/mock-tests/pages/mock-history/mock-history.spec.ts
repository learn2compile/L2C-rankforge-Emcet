import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { API_BASE_URL } from '../../../../core/config/api.config';
import { clearCsrfCookie, flushMicrotasks, http, providersForApiSpec, signInTestUser } from '../../../../core/testing/api-test-utils';
import { MockHistoryPage } from './mock-history';

describe('MockHistoryPage', () => {
  beforeEach(() => { TestBed.configureTestingModule({ imports: [MockHistoryPage], providers: [...providersForApiSpec(), provideRouter([])] }); signInTestUser(); });
  afterEach(() => { http().verify(); clearCsrfCookie(); });
  const render = async (attempts: unknown[]) => {
    const fixture = TestBed.createComponent(MockHistoryPage); fixture.detectChanges();
    http().expectOne(`${API_BASE_URL}/mock-tests/attempts?limit=50`).flush({ page: 1, limit: 50, total: attempts.length, attempts }); await flushMicrotasks(); fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };
  it('lists finished attempts with score and open ones as resumable', async () => {
    const el = await render([
      { id: 'a2', status: 'in_progress', title: 'Demo Mock', testCode: 'm', startedAt: '2026-01-02T10:00:00Z', deadlineAt: 'x', submittedAt: null, autoSubmitted: false, score: null, maxScore: null, correct: null, totalQuestions: 30, includesDemo: true },
      { id: 'a1', status: 'submitted', title: 'Demo Mock', testCode: 'm', startedAt: '2026-01-01T10:00:00Z', deadlineAt: 'x', submittedAt: 'y', autoSubmitted: true, score: 12, maxScore: 30, correct: 12, totalQuestions: 30, includesDemo: true },
    ]);
    const items = el.querySelectorAll('.list li'); expect(items.length).toBe(2);
    expect(items[0].textContent).toContain('Resume'); expect(items[1].textContent).toContain('12 / 30'); expect(items[1].textContent).toContain('auto-submitted');
    expect(items[1].querySelector('a')?.getAttribute('href')).toBe('/mock-tests/attempts/a1'); expect(items[0].querySelector('a')?.getAttribute('href')).toBe('/exam/a2');
  });
  it('shows an empty state', async () => { expect((await render([])).textContent).toContain('No attempts yet'); });
});
