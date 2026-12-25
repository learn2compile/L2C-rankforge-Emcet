import { ChangeDetectionStrategy, Component, OnInit, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { ErrorStateComponent, LoadingStateComponent } from '../../shared/components/feedback/feedback-states.component';
import { DashboardService } from './dashboard.service';

const SUBJECT_ICON: Record<string, string> = { math: '∑', physics: 'ϟ', chemistry: '⚗' };

/** Screen: Home dashboard. Shows only what the server reports; a new student sees zeros and honest empty states, never sample numbers. */
@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [RouterLink, LoadingStateComponent, ErrorStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss'
})
export class Dashboard implements OnInit {
  private readonly auth = inject(AuthService);
  protected readonly service = inject(DashboardService);
  protected readonly data = this.service.dashboard.data;
  protected readonly status = this.service.dashboard.status;
  protected readonly error = this.service.dashboard.error;

  protected readonly today = new Intl.DateTimeFormat('en-IN', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
  protected readonly examName = computed(() => (this.data()?.exam === 'TS' ? 'TS EAPCET' : 'AP EAPCET'));
  protected readonly levelProgress = computed(() => { const x = this.data()?.xp; return x ? (x.xpIntoLevel / x.xpPerLevel) * 100 : 0; });
  protected readonly missionProgress = computed(() => { const m = this.data()?.missions; return m && m.items.length ? (m.completed / m.items.length) * 100 : 0; });
  protected readonly focusHours = computed(() => ((this.data()?.stats.minutesThisWeek ?? 0) / 60).toFixed(1));

  protected get firstName(): string { return this.data()?.student.firstName || this.auth.user()?.name?.split(' ')[0] || 'Student'; }
  protected get greeting(): string {
    const hour = new Date().getHours();
    return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  }
  protected icon(code: string): string { return SUBJECT_ICON[code] ?? '✦'; }
  protected pct(current: number, target: number): number { return Math.min(100, Math.round((current / target) * 100)); }

  ngOnInit(): void { void this.service.load(); }
  protected reload(): void { void this.service.load(); }
}
