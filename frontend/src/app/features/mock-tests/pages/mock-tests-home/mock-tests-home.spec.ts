import { TestBed } from '@angular/core/testing';
import { API_BASE_URL } from '../../../../core/config/api.config';
import { clearCsrfCookie, flushMicrotasks, http, providersForApiSpec, signInTestUser } from '../../../../core/testing/api-test-utils';
import { SyllabusOverview } from '../../../learning/models/syllabus.model';
import { MockTestsHomePage } from './mock-tests-home';

const overview: SyllabusOverview = {
  overall: { topicsTotal: 15, topicsCompleted: 3, progressPercent: 20 },
  subjects: [{ code: 'math', name: 'Mathematics', chaptersTotal: 3, topicsTotal: 5, topicsCompleted: 3, topicsInProgress: 0, progressPercent: 60, nextTopic: null }],
};

describe('MockTestsHomePage', () => {
  beforeEach(() => { TestBed.configureTestingModule({ imports: [MockTestsHomePage], providers: providersForApiSpec() }); signInTestUser(); });
  afterEach(() => { http().verify(); clearCsrfCookie(); });

  it('says tests are unavailable, shows real syllabus progress, and has no fake attempt controls', async () => {
    const fixture = TestBed.createComponent(MockTestsHomePage);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-loading-state')).not.toBeNull();
    http().expectOne(`${API_BASE_URL}/syllabus/subjects`).flush(overview);
    await flushMicrotasks(); fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.notice')?.textContent).toContain('not available yet');
    expect(el.querySelector('.coverage-card')?.textContent).toContain('3 of 15 topics completed');
    expect(el.querySelector('.coverage-card [role=progressbar]')?.getAttribute('aria-valuenow')).toBe('20');
    expect(Array.from(el.querySelectorAll('.links a')).map((a) => a.getAttribute('href'))).toEqual(['/learn/subjects', '/learn/study-plan']);
    expect(el.querySelectorAll('.planned .pill').length).toBe(4);
    expect(el.querySelectorAll('button').length).toBe(0);
  });

  it('keeps the honest notice and offers retry when progress cannot be loaded', async () => {
    const fixture = TestBed.createComponent(MockTestsHomePage);
    fixture.detectChanges();
    http().expectOne(`${API_BASE_URL}/syllabus/subjects`).flush({}, { status: 0, statusText: 'Unknown' });
    await flushMicrotasks(); fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-error-state')).not.toBeNull();
    expect(el.querySelector('.notice')).not.toBeNull();
    el.querySelector<HTMLButtonElement>('app-error-state button')!.click();
    http().expectOne(`${API_BASE_URL}/syllabus/subjects`).flush(overview);
    await flushMicrotasks(); fixture.detectChanges();
    expect(el.querySelector('.coverage-card')).not.toBeNull();
  });
});
