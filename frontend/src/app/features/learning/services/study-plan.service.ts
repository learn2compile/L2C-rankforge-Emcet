import { isPlatformBrowser } from '@angular/common';
import { Injectable, effect, PLATFORM_ID, inject, signal } from '@angular/core';
import { ApiClient } from '../../../core/services/api-client';
import { AuthService } from '../../../core/services/auth.service';
import { StudyPlan } from '../models/study-plan.model';

interface PlanResponse { plan: StudyPlan }

/**
 * Client for /study-plan. The server owns XP, levels, streaks and mission state; this service only
 * stores the latest server answer. Every mutation returns the full refreshed plan.
 */
@Injectable({ providedIn: 'root' })
export class StudyPlanService {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  constructor() {
    // Forget cached data when the student signs out or the session expires.
    effect(() => { if (this.auth.user() === null) this.reset(); });
  }

  readonly plan = signal<StudyPlan | null>(null);
  readonly loading = signal(false);
  readonly loadError = signal('');
  readonly busy = signal(false);
  readonly actionError = signal('');

  async load(): Promise<void> {
    if (!this.isBrowser) return;
    this.loading.set(true);
    this.loadError.set('');
    try { this.plan.set((await this.api.get<PlanResponse>('/study-plan')).plan); }
    catch (error) { this.loadError.set(this.api.errorMessage(error)); }
    finally { this.loading.set(false); }
  }

  saveGoals(dailyMinutes: number, dailyQuestions: number): Promise<boolean> {
    return this.mutate(() => this.api.put<PlanResponse>('/study-plan/goals', { dailyMinutes, dailyQuestions }));
  }
  startMission(id: number): Promise<boolean> { return this.mutate(() => this.api.post<PlanResponse>(`/study-plan/missions/${id}/start`)); }
  completeMission(id: number): Promise<boolean> { return this.mutate(() => this.api.post<PlanResponse>(`/study-plan/missions/${id}/complete`)); }
  claimBonusSession(): Promise<boolean> { return this.mutate(() => this.api.post<PlanResponse>('/study-plan/bonus')); }
  clearActionError(): void { this.actionError.set(''); }

  reset(): void { this.plan.set(null); this.loadError.set(''); this.actionError.set(''); }

  private async mutate(request: () => Promise<PlanResponse>): Promise<boolean> {
    if (this.busy()) return false; // ignore double taps while a request is in flight
    this.busy.set(true);
    this.actionError.set('');
    try { this.plan.set((await request()).plan); return true; }
    catch (error) { this.actionError.set(this.api.errorMessage(error)); return false; }
    finally { this.busy.set(false); }
  }
}
