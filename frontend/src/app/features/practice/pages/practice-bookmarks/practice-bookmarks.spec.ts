import { TestBed } from '@angular/core/testing';
import { API_BASE_URL } from '../../../../core/config/api.config';
import { clearCsrfCookie, flushMicrotasks, http, providersForApiSpec, signInTestUser } from '../../../../core/testing/api-test-utils';
import { PracticeBookmarksPage } from './practice-bookmarks';

const URL = `${API_BASE_URL}/practice/bookmarks?limit=50`;
const item = { questionId: 7, savedAt: '2026-12-01T00:00:00Z', stem: 'What is a set?', difficulty: 'easy', isDemo: false, topic: 'Sets', subject: { code: 'math', name: 'Mathematics' } };

describe('PracticeBookmarksPage', () => {
  beforeEach(() => { TestBed.configureTestingModule({ imports: [PracticeBookmarksPage], providers: providersForApiSpec() }); signInTestUser(); });
  afterEach(() => { http().verify(); clearCsrfCookie(); });

  it('lists saved questions and removes one, then reloads from the server', async () => {
    const f = TestBed.createComponent(PracticeBookmarksPage); f.detectChanges();
    http().expectOne(URL).flush({ page: 1, limit: 50, total: 1, bookmarks: [item] }); await flushMicrotasks(); f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.textContent).toContain('What is a set?'); expect(el.textContent).not.toMatch(/correct answer|Because/i);
    el.querySelector<HTMLButtonElement>('li button')!.click(); await flushMicrotasks();
    http().expectOne(`${API_BASE_URL}/practice/bookmarks/7`).flush({ questionId: 7, bookmarked: false }); await flushMicrotasks();
    http().expectOne(URL).flush({ page: 1, limit: 50, total: 0, bookmarks: [] }); await flushMicrotasks(); f.detectChanges();
    expect(el.textContent).toContain('Nothing saved yet');
  });

  it('shows the error message when removing fails and keeps the list', async () => {
    const f = TestBed.createComponent(PracticeBookmarksPage); f.detectChanges();
    http().expectOne(URL).flush({ page: 1, limit: 50, total: 1, bookmarks: [item] }); await flushMicrotasks(); f.detectChanges();
    f.nativeElement.querySelector('li button').click(); await flushMicrotasks();
    http().expectOne(`${API_BASE_URL}/practice/bookmarks/7`).flush({ error: { code: 'X', message: 'Try again.' } }, { status: 500, statusText: 'Server Error' }); await flushMicrotasks(); f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Try again.'); expect(f.nativeElement.textContent).toContain('What is a set?');
  });
});
