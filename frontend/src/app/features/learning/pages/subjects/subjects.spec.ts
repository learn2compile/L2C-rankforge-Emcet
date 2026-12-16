import { TestBed } from '@angular/core/testing';
import { API_BASE_URL } from '../../../../core/config/api.config';
import { clearCsrfCookie, flushMicrotasks, http, providersForApiSpec, signInTestUser } from '../../../../core/testing/api-test-utils';
import { SyllabusOverview } from '../../models/syllabus.model';
import { SubjectsPage } from './subjects';

const overview: SyllabusOverview = {
  overall: { topicsTotal: 15, topicsCompleted: 3, progressPercent: 20 },
  subjects: [
    { code: 'math', name: 'Mathematics', chaptersTotal: 3, topicsTotal: 5, topicsCompleted: 2, topicsInProgress: 1, progressPercent: 40, nextTopic: { id: 3, name: 'Matrices and determinants', chapter: 'Algebra' } },
    { code: 'physics', name: 'Physics', chaptersTotal: 4, topicsTotal: 5, topicsCompleted: 0, topicsInProgress: 0, progressPercent: 0, nextTopic: { id: 6, name: 'Laws of motion', chapter: 'Mechanics' } },
    { code: 'chemistry', name: 'Chemistry', chaptersTotal: 4, topicsTotal: 5, topicsCompleted: 5, topicsInProgress: 0, progressPercent: 100, nextTopic: null },
  ],
};

describe('SubjectsPage', () => {
  beforeEach(() => { TestBed.configureTestingModule({ imports: [SubjectsPage], providers: providersForApiSpec() }); signInTestUser(); });
  afterEach(() => { http().verify(); clearCsrfCookie(); });

  it('renders subjects with real progress, next topic and the right links', async () => {
    const fixture = TestBed.createComponent(SubjectsPage);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-loading-state')).not.toBeNull();
    http().expectOne(`${API_BASE_URL}/syllabus/subjects`).flush(overview);
    await flushMicrotasks(); fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('20%');
    expect(el.textContent).toContain('3 of 15 topics completed');
    const cards = Array.from(el.querySelectorAll('.card'));
    expect(cards.length).toBe(3);
    expect(cards[0].className).toContain('subject-math');
    expect(cards[0].textContent).toContain('Matrices and determinants');
    expect(cards[1].querySelector('a.open')?.textContent).toContain('Open subject');
    expect(cards[0].querySelector('a.open')?.textContent).toContain('Continue');
    expect(cards[2].textContent).toContain('completed every topic');
    expect(cards[0].querySelector('a.open')?.getAttribute('href')).toBe('/learn/subjects/math');
    expect(cards[0].querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')).toBe('40');
  });

  it('shows an error with retry when the API fails', async () => {
    const fixture = TestBed.createComponent(SubjectsPage);
    fixture.detectChanges();
    http().expectOne(`${API_BASE_URL}/syllabus/subjects`).flush({}, { status: 0, statusText: 'Unknown' });
    await flushMicrotasks(); fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-error-state')?.textContent).toContain('Could not connect');
    el.querySelector<HTMLButtonElement>('app-error-state button')!.click();
    http().expectOne(`${API_BASE_URL}/syllabus/subjects`).flush(overview);
    await flushMicrotasks(); fixture.detectChanges();
    expect(el.querySelectorAll('.card').length).toBe(3);
  });
});
