import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { API_BASE_URL } from '../../../../core/config/api.config';
import { clearCsrfCookie, flushMicrotasks, http, providersForApiSpec, signInTestUser } from '../../../../core/testing/api-test-utils';
import { MockTestDetail } from '../../models/mock-test.model';
import { MockTestDetailPage } from './mock-test-detail';

const detail = (extra = {}): MockTestDetail => ({
  test: { code: 'rf-demo-mock-001', title: 'Demo Mock', exam: 'ANY', durationMinutes: 60, marksCorrect: 1, marksIncorrect: 0, totalQuestions: 30, isOfficialPattern: false, usesDemoQuestions: true, description: null, testType: 'DEVELOPMENT_DEMO',
    startable: true, unavailableReason: null, openAttempt: null, sections: [{ subject: 'math', name: 'Mathematics', questions: 10, available: 10 }], ...extra },
  instructions: ['Each question has four options.'], rules: ['The timer is kept by the server.'],
});

describe('MockTestDetailPage', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [MockTestDetailPage], providers: [...providersForApiSpec(), provideRouter([]), { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ code: 'rf-demo-mock-001' }) } } }] });
    signInTestUser();
  });
  afterEach(() => { http().verify(); clearCsrfCookie(); });
  const URL = `${API_BASE_URL}/mock-tests/rf-demo-mock-001`;

  it('shows the instructions and rules from the server, then starts and opens the attempt', async () => {
    const fixture = TestBed.createComponent(MockTestDetailPage); fixture.detectChanges();
    http().expectOne(URL).flush(detail()); await flushMicrotasks(); fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Each question has four options.'); expect(el.textContent).toContain('The timer is kept by the server.'); expect(el.textContent).toContain('No penalty');
    const nav = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    expect(el.querySelector<HTMLButtonElement>('button.primary')!.disabled).toBe(true); // must tick the declaration first
    const box = el.querySelector<HTMLInputElement>('.declare input')!; box.click(); fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('button.primary')!.click(); await flushMicrotasks();
    http().expectOne(`${URL}/attempts`).flush({ attempt: { id: 'a9' }, questions: [], resumed: false }, { status: 201, statusText: 'Created' }); await flushMicrotasks();
    expect(nav).toHaveBeenCalledWith(['/exam', 'a9']);
  });
  it('offers Resume instead of Start when an attempt is open, and hides Start when not ready', async () => {
    let fixture = TestBed.createComponent(MockTestDetailPage); fixture.detectChanges();
    http().expectOne(URL).flush(detail({ openAttempt: { id: 'a1', deadlineAt: 'x' } })); await flushMicrotasks(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('a.primary')?.getAttribute('href')).toBe('/exam/a1');
    fixture = TestBed.createComponent(MockTestDetailPage); fixture.detectChanges();
    http().expectOne(URL).flush(detail({ startable: false, unavailableReason: 'Not enough verified questions yet.' })); await flushMicrotasks(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('button.primary')).toBeNull(); expect(fixture.nativeElement.textContent).toContain('Not enough verified');
  });
  it('shows the server message if starting fails', async () => {
    const fixture = TestBed.createComponent(MockTestDetailPage); fixture.detectChanges();
    http().expectOne(URL).flush(detail()); await flushMicrotasks(); fixture.detectChanges();
    fixture.nativeElement.querySelector('.declare input').click(); fixture.detectChanges();
    fixture.nativeElement.querySelector('button.primary').click(); await flushMicrotasks();
    http().expectOne(`${URL}/attempts`).flush({ error: { code: 'NOT_ENOUGH_QUESTIONS', message: 'This mock test is not ready yet.' } }, { status: 409, statusText: 'x' });
    await flushMicrotasks(); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('not ready yet');
  });
});
