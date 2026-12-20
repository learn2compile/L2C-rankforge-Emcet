import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, effect, inject } from '@angular/core';
import { ApiClient } from '../../../core/services/api-client';
import { AuthService } from '../../../core/services/auth.service';
import { AsyncResource } from '../../../core/utils/async-resource';
import { PracticeOverview } from '../models/practice.model';

/** Client for /practice. For now: how many verified questions exist (counts only; the server never sends answers here). */
@Injectable({ providedIn: 'root' })
export class PracticeService {
  private readonly api = inject(ApiClient);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly overview = new AsyncResource(() => this.api.get<PracticeOverview>('/practice/overview'));

  constructor() {
    const auth = inject(AuthService);
    effect(() => { if (auth.user() === null) this.overview.reset(); });
  }

  loadOverview(): Promise<void> { return this.isBrowser ? this.overview.load() : Promise.resolve(); }
}
