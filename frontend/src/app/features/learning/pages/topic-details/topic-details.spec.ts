import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { API_BASE_URL } from '../../../../core/config/api.config';
import { clearCsrfCookie, flushMicrotasks, http, providersForApiSpec, signInTestUser } from '../../../../core/testing/api-test-utils';
import { TopicDetail } from '../../models/syllabus.model';
import { TopicDetailsPage } from './topic-details';

const topic = (over: Partial<TopicDetail> = {}): TopicDetail => ({
  id: 7, name: 'Matrices', status: 'not_started', estimatedMinutes: 40, practiceQuestions: 20,
  subject: { code: 'math', name: 'Mathematics' }, chapter: { id: 2, name: 'Algebra' }, position: { index: 2, total: 5 },
  previousTopic: { id: 6, name: 'Integration' }, nextTopic: { id: 8, name: 'Determinants' }, ...over,
});

describe('TopicDetailsPage', () => {
  let params: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  beforeEach(() => {
    params = new BehaviorSubject(convertToParamMap({ id: '7' }));
    TestBed.configureTestingModule({ imports: [TopicDetailsPage], providers: [...providersForApiSpec(), { provide: ActivatedRoute, useValue: { paramMap: params } }] });
    signInTestUser();
  });
  afterEach(() => { http().verify(); clearCsrfCookie(); });

  async function render(first = topic()) {
    const fixture = TestBed.createComponent(TopicDetailsPage);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('app-loading-state')).not.toBeNull();
    http().expectOne(`${API_BASE_URL}/syllabus/topics/7`).flush({ topic: first });
    await flushMicrotasks(); fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('shows the topic, its place in the syllabus and neighbour links', async () => {
    const { el } = await render();
    expect(el.querySelector('h1')?.textContent).toContain('Matrices');
    expect(el.textContent).toContain('Topic 2 of 5');
    expect(el.querySelector('.hero')?.className).toContain('subject-math');
    expect(el.querySelector('a.prev')?.getAttribute('href')).toBe('/learn/topics/6');
    expect(el.querySelector('a.next')?.getAttribute('href')).toBe('/learn/topics/8');
    expect(el.querySelector('.soon')?.textContent).toContain('have not been published');
  });

  it('starts then completes a topic through the API and shows the server state', async () => {
    const { fixture, el } = await render();
    el.querySelector<HTMLButtonElement>('button.primary')!.click();
    await flushMicrotasks();
    http().expectOne((r) => r.method === 'PUT' && r.url === `${API_BASE_URL}/syllabus/topics/7/progress`).flush({ subject: {} });
    await flushMicrotasks();
    http().expectOne(`${API_BASE_URL}/syllabus/topics/7`).flush({ topic: topic({ status: 'in_progress' }) });
    await flushMicrotasks(); fixture.detectChanges();
    expect(el.querySelector('.pill')?.textContent).toContain('In progress');
    expect(el.querySelector('button.primary')?.textContent).toContain('Mark complete');
  });

  it('shows an error with retry when the topic cannot be loaded', async () => {
    const fixture = TestBed.createComponent(TopicDetailsPage);
    fixture.detectChanges();
    http().expectOne(`${API_BASE_URL}/syllabus/topics/7`).flush({ error: { code: 'TOPIC_NOT_FOUND', message: 'Topic not found.' } }, { status: 404, statusText: 'Not Found' });
    await flushMicrotasks(); fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-error-state')?.textContent).toContain('Topic not found.');
    el.querySelector<HTMLButtonElement>('app-error-state button')!.click();
    http().expectOne(`${API_BASE_URL}/syllabus/topics/7`).flush({ topic: topic() });
    await flushMicrotasks(); fixture.detectChanges();
    expect(el.querySelector('h1')?.textContent).toContain('Matrices');
  });

  it('reloads when the route id changes (previous/next navigation)', async () => {
    const { fixture, el } = await render();
    params.next(convertToParamMap({ id: '8' }));
    http().expectOne(`${API_BASE_URL}/syllabus/topics/8`).flush({ topic: topic({ id: 8, name: 'Determinants' }) });
    await flushMicrotasks(); fixture.detectChanges();
    expect(el.querySelector('h1')?.textContent).toContain('Determinants');
  });
});
