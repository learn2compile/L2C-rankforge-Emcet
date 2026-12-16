import { isPlatformBrowser } from '@angular/common';
import { Injectable, effect, PLATFORM_ID, inject, signal } from '@angular/core';
import { ApiClient } from '../../../core/services/api-client';
import { AuthService } from '../../../core/services/auth.service';
import { SubjectCode, SubjectDetail, SyllabusOverview, TopicDetail, TopicStatus } from '../models/syllabus.model';

/** Client for /syllabus: subject list with progress, per-subject chapters/topics, and topic status. */
@Injectable({ providedIn: 'root' })
export class SyllabusService {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  constructor() {
    // Forget cached data when the student signs out or the session expires.
    effect(() => { if (this.auth.user() === null) this.reset(); });
  }

  readonly overview = signal<SyllabusOverview | null>(null);
  readonly overviewLoading = signal(false);
  readonly overviewError = signal('');

  async loadOverview(): Promise<void> {
    if (!this.isBrowser) return;
    this.overviewLoading.set(true);
    this.overviewError.set('');
    try { this.overview.set(await this.api.get<SyllabusOverview>('/syllabus/subjects')); }
    catch (error) { this.overviewError.set(this.api.errorMessage(error)); }
    finally { this.overviewLoading.set(false); }
  }

  async getSubject(code: SubjectCode | string): Promise<SubjectDetail> {
    return (await this.api.get<{ subject: SubjectDetail }>(`/syllabus/subjects/${encodeURIComponent(code)}`)).subject;
  }

  async getTopic(id: number | string): Promise<TopicDetail> {
    return (await this.api.get<{ topic: TopicDetail }>(`/syllabus/topics/${encodeURIComponent(String(id))}`)).topic;
  }

  /** Sets a topic's status and returns the refreshed topic (the server owns the state). */
  async setTopicStatusFor(topicId: number, status: TopicStatus): Promise<TopicDetail> {
    await this.setTopicStatus(topicId, status);
    return this.getTopic(topicId);
  }

  async setTopicStatus(topicId: number, status: TopicStatus): Promise<SubjectDetail> {
    const { subject } = await this.api.put<{ subject: SubjectDetail }>(`/syllabus/topics/${topicId}/progress`, { status });
    this.overview.set(null); // progress changed: the subject list must be refetched next time
    return subject;
  }

  errorMessage(error: unknown): string { return this.api.errorMessage(error); }
  reset(): void { this.overview.set(null); this.overviewError.set(''); }
}
