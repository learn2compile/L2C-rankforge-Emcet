import { isPlatformBrowser } from '@angular/common';
import { Injectable, effect, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { EXAM_OPTIONS, ExamCode, examLabel } from '../models/exam.model';
import { ApiClient } from './api-client';
import { AuthService } from './auth.service';

interface ProfileResponse { profile: { exam: ExamCode; targetYear: number } }

/** The student's selected exam (AP or TS). The backend profile is the source of truth. */
@Injectable({ providedIn: 'root' })
export class ExamContextService {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  constructor() {
    // Forget cached data when the student signs out or the session expires.
    effect(() => { if (this.auth.user() === null) this.reset(); });
  }
  private loaded = false;

  readonly options = EXAM_OPTIONS;
  readonly exam = signal<ExamCode | null>(null);
  readonly targetYear = signal<number | null>(null);
  readonly label = computed(() => { const code = this.exam(); return code ? examLabel(code) : ''; });
  readonly error = signal('');

  /** Loads the profile once per session; safe to call from several places. */
  async ensureLoaded(): Promise<void> {
    if (!this.isBrowser || this.loaded) return;
    this.loaded = true;
    try {
      const { profile } = await this.api.get<ProfileResponse>('/profile');
      this.exam.set(profile.exam);
      this.targetYear.set(profile.targetYear);
    } catch (error) {
      this.loaded = false;
      this.error.set(this.api.errorMessage(error));
    }
  }

  async change(exam: ExamCode): Promise<boolean> {
    const previous = this.exam();
    this.exam.set(exam); // optimistic
    this.error.set('');
    try {
      const { profile } = await this.api.put<ProfileResponse>('/profile/exam', { exam });
      this.exam.set(profile.exam);
      return true;
    } catch (error) {
      this.exam.set(previous);
      this.error.set(this.api.errorMessage(error));
      return false;
    }
  }

  reset(): void { this.loaded = false; this.exam.set(null); this.targetYear.set(null); }
}
