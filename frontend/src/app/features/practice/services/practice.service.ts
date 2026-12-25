import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, effect, inject } from '@angular/core';
import { ApiClient } from '../../../core/services/api-client';
import { AuthService } from '../../../core/services/auth.service';
import { AsyncResource } from '../../../core/utils/async-resource';
import { BookmarkList, PracticeHistory, PracticeOverview, PracticeSessionDetail, StartPracticeRequest } from '../models/practice.model';

/** Client for /practice. The server chooses the questions, stores answers and does all grading; this class only carries requests. */
@Injectable({ providedIn: 'root' })
export class PracticeService {
  private readonly api = inject(ApiClient);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly overview = new AsyncResource(() => this.api.get<PracticeOverview>('/practice/overview'));
  readonly history = new AsyncResource(() => this.api.get<PracticeHistory>('/practice/history?limit=30'));
  readonly bookmarks = new AsyncResource(() => this.api.get<BookmarkList>('/practice/bookmarks?limit=50'));

  constructor() {
    const auth = inject(AuthService);
    effect(() => { if (auth.user() === null) { this.overview.reset(); this.history.reset(); this.bookmarks.reset(); } });
  }

  loadOverview(): Promise<void> { return this.isBrowser ? this.overview.load() : Promise.resolve(); }
  loadHistory(): Promise<void> { return this.isBrowser ? this.history.load() : Promise.resolve(); }
  loadBookmarks(): Promise<void> { return this.isBrowser ? this.bookmarks.load() : Promise.resolve(); }

  start(request: StartPracticeRequest): Promise<PracticeSessionDetail> { return this.api.post('/practice/sessions', request); }
  session(id: string): Promise<PracticeSessionDetail> { return this.api.get(`/practice/sessions/${encodeURIComponent(id)}`); }
  saveAnswer(id: string, position: number, selectedPosition: number | null): Promise<{ position: number; selectedPosition: number | null }> {
    return this.api.post(`/practice/sessions/${encodeURIComponent(id)}/answers`, { position, selectedPosition });
  }
  submit(id: string): Promise<PracticeSessionDetail> { return this.api.post(`/practice/sessions/${encodeURIComponent(id)}/submit`); }
  addBookmark(questionId: number): Promise<{ questionId: number; bookmarked: boolean }> { return this.api.post('/practice/bookmarks', { questionId }); }
  removeBookmark(questionId: number): Promise<{ questionId: number; bookmarked: boolean }> { return this.api.delete(`/practice/bookmarks/${questionId}`); }
  errorMessage(error: unknown): string { return this.api.errorMessage(error); }
}
