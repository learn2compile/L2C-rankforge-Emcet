import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, effect, inject } from '@angular/core';
import { ApiClient } from '../../../core/services/api-client';
import { AuthService } from '../../../core/services/auth.service';
import { AsyncResource } from '../../../core/utils/async-resource';
import { MockAttemptDetail, MockAttemptList, MockTestDetail, MockTestList, SavedAnswer } from '../models/mock-test.model';

/** Client for /mock-tests. The server owns the timer, the question set, the answer keys and the score. */
@Injectable({ providedIn: 'root' })
export class MockTestsService {
  private readonly api = inject(ApiClient);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly tests = new AsyncResource(() => this.api.get<MockTestList>('/mock-tests'));
  readonly history = new AsyncResource(() => this.api.get<MockAttemptList>('/mock-tests/attempts?limit=50'));
  readonly detail = new AsyncResource((code: string) => this.api.get<MockTestDetail>(`/mock-tests/${encodeURIComponent(code)}`));

  constructor() {
    const auth = inject(AuthService);
    effect(() => { if (auth.user() === null) { this.tests.reset(); this.history.reset(); this.detail.reset(); } });
  }

  loadTests(): Promise<void> { return this.isBrowser ? this.tests.load() : Promise.resolve(); }
  loadHistory(): Promise<void> { return this.isBrowser ? this.history.load() : Promise.resolve(); }
  loadDetail(code: string): Promise<void> { return this.isBrowser ? this.detail.load(code) : Promise.resolve(); }

  start(code: string): Promise<MockAttemptDetail> { return this.api.post(`/mock-tests/${encodeURIComponent(code)}/attempts`); }
  attempt(id: string): Promise<MockAttemptDetail> { return this.api.get(`/mock-tests/attempts/${encodeURIComponent(id)}`); }
  saveAnswer(id: string, change: { position: number; selectedPosition?: number | null; markedForReview?: boolean; visited?: boolean }): Promise<SavedAnswer> {
    return this.api.put(`/mock-tests/attempts/${encodeURIComponent(id)}/answers`, change);
  }
  reportWindowEvent(id: string, kind: 'tab_hidden' | 'window_blur' | 'fullscreen_exit'): Promise<{ windowEvents: number }> {
    return this.api.post(`/mock-tests/attempts/${encodeURIComponent(id)}/events`, { kind });
  }
  submit(id: string): Promise<MockAttemptDetail> { return this.api.post(`/mock-tests/attempts/${encodeURIComponent(id)}/submit`); }
  errorMessage(error: unknown): string { return this.api.errorMessage(error); }
}
