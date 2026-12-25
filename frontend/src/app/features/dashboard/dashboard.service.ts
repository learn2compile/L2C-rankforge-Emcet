import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, effect, inject } from '@angular/core';
import { ApiClient } from '../../core/services/api-client';
import { AuthService } from '../../core/services/auth.service';
import { AsyncResource } from '../../core/utils/async-resource';
import { Dashboard } from './dashboard.model';

/** Client for GET /dashboard. Read-only: XP, streaks and missions are changed by the server through their own endpoints. */
@Injectable({ providedIn: 'root' })
export class DashboardService {
  private readonly api = inject(ApiClient);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  readonly dashboard = new AsyncResource(async () => (await this.api.get<{ dashboard: Dashboard }>('/dashboard')).dashboard, (e) => this.api.errorMessage(e));

  constructor() {
    const auth = inject(AuthService);
    effect(() => { if (auth.user() === null) this.dashboard.reset(); });
  }

  load(): Promise<void> { return this.isBrowser ? this.dashboard.load() : Promise.resolve(); }
}
