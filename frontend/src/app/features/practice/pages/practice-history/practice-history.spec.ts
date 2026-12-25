import { TestBed } from '@angular/core/testing';
import { API_BASE_URL } from '../../../../core/config/api.config';
import { clearCsrfCookie, flushMicrotasks, http, providersForApiSpec, signInTestUser } from '../../../../core/testing/api-test-utils';
import { PracticeHistoryPage } from './practice-history';

describe('PracticeHistoryPage', () => {
  beforeEach(() => { TestBed.configureTestingModule({ imports: [PracticeHistoryPage], providers: providersForApiSpec() }); signInTestUser(); });
  afterEach(() => { http().verify(); clearCsrfCookie(); });
  const URL = `${API_BASE_URL}/practice/history?limit=30`;

  it('lists sessions with their score, and marks unfinished ones as resumable', async () => {
    const f = TestBed.createComponent(PracticeHistoryPage); f.detectChanges();
    http().expectOne(URL).flush({ page: 1, limit: 30, total: 2, sessions: [
      { id: 'a', status: 'submitted', totalQuestions: 10, startedAt: '2026-12-01T10:00:00Z', submittedAt: '2026-12-01T10:20:00Z', correct: 7, scorePercent: 70, includesDemo: false, subject: { code: 'math', name: 'Mathematics' }, topic: 'Sets' },
      { id: 'b', status: 'in_progress', totalQuestions: 5, startedAt: '2026-12-02T10:00:00Z', submittedAt: null, correct: null, scorePercent: null, includesDemo: false, subject: null, topic: null }] });
    await flushMicrotasks(); f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.list li').length).toBe(2);
    expect(el.textContent).toContain('70%'); expect(el.textContent).toContain('Sets'); expect(el.textContent).toContain('In progress'); expect(el.textContent).toContain('Mixed practice');
    expect(el.querySelector('a[href="/practice/sessions/b"]')).not.toBeNull();
  });

  it('shows an empty state and an error with retry', async () => {
    const f = TestBed.createComponent(PracticeHistoryPage); f.detectChanges();
    http().expectOne(URL).flush({}, { status: 500, statusText: 'Server Error' }); await flushMicrotasks(); f.detectChanges();
    expect(f.nativeElement.querySelector('app-error-state')).not.toBeNull();
    f.nativeElement.querySelector('app-error-state button').click();
    http().expectOne(URL).flush({ page: 1, limit: 30, total: 0, sessions: [] }); await flushMicrotasks(); f.detectChanges();
    expect(f.nativeElement.textContent).toContain('No sessions yet');
  });
});
