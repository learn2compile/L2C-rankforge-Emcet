import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { API_BASE_URL } from '../../../../core/config/api.config';
import { clearCsrfCookie, flushMicrotasks, http, providersForApiSpec, signInTestUser } from '../../../../core/testing/api-test-utils';
import { SubjectDetail } from '../../models/syllabus.model';
import { SubjectDetailsPage } from './subject-details';

const detail = (status: 'not_started' | 'in_progress' | 'completed'): SubjectDetail => ({
  code: 'math', name: 'Mathematics', topicsTotal: 2, topicsCompleted: status === 'completed' ? 1 : 0, progressPercent: status === 'completed' ? 50 : 0,
  nextTopic: { id: 11, name: 'Differentiation', chapter: 'Calculus' },
  chapters: [{ id: 1, name: 'Calculus', topicsTotal: 2, topicsCompleted: status === 'completed' ? 1 : 0, progressPercent: status === 'completed' ? 50 : 0, topics: [
    { id: 10, name: 'Integration', status, estimatedMinutes: 40, practiceQuestions: 20 },
    { id: 11, name: 'Differentiation', status: 'not_started', estimatedMinutes: 40, practiceQuestions: 20 }] }],
});

describe('SubjectDetailsPage', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [SubjectDetailsPage], providers: [...providersForApiSpec(), { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ code: 'math' })) } }] });
    signInTestUser();
  });
  afterEach(() => { http().verify(); clearCsrfCookie(); });

  it('loads the subject by route param and advances a topic through the API', async () => {
    const fixture = TestBed.createComponent(SubjectDetailsPage);
    fixture.detectChanges();
    http().expectOne(`${API_BASE_URL}/syllabus/subjects/math`).flush({ subject: detail('not_started') });
    await flushMicrotasks(); fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toContain('Mathematics');
    expect(el.querySelector('details')?.hasAttribute('open')).toBe(true);
    const first = el.querySelectorAll<HTMLButtonElement>('.action')[0];
    expect(first.textContent?.trim()).toBe('Start topic');
    first.click();
    await flushMicrotasks();
    const req = http().expectOne(`${API_BASE_URL}/syllabus/topics/10/progress`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ status: 'in_progress' });
    req.flush({ subject: detail('in_progress') });
    await flushMicrotasks(); fixture.detectChanges();
    expect(el.querySelectorAll<HTMLButtonElement>('.action')[0].textContent?.trim()).toBe('Mark complete');
  });

  it('shows the server message when the subject does not exist', async () => {
    const fixture = TestBed.createComponent(SubjectDetailsPage);
    fixture.detectChanges();
    http().expectOne(`${API_BASE_URL}/syllabus/subjects/math`).flush({ error: { code: 'SUBJECT_NOT_FOUND', message: 'Subject not found.' } }, { status: 404, statusText: 'Not Found' });
    await flushMicrotasks(); fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('app-error-state')?.textContent).toContain('Subject not found.');
  });
});
