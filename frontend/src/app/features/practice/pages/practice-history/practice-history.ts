import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EmptyStateComponent, ErrorStateComponent, LoadingStateComponent } from '../../../../shared/components/feedback/feedback-states.component';
import { PageHeaderComponent } from '../../../../shared/components/page-header/page-header.component';
import { PracticeService } from '../../services/practice.service';

/** Screen: the student's practice sessions, newest first. Open one to resume it or review it. */
@Component({
  selector: 'app-practice-history-page',
  standalone: true,
  imports: [RouterLink, PageHeaderComponent, LoadingStateComponent, ErrorStateComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header eyebrow="Practice" title="Practice history" description="Every session you started. Unfinished ones can be resumed." />
    @switch (practice.history.status()) {
      @case ('loading') { <app-loading-state label="Loading history" [count]="3" /> }
      @case ('error') { <app-error-state [message]="practice.history.error()" (retry)="practice.history.reload()" /> }
      @case ('ready') {
        @if (practice.history.data()!.sessions.length === 0) { <app-empty-state title="No sessions yet" message="Start a practice session and it will appear here." /> }
        @else {
          <ul class="list">
            @for (s of practice.history.data()!.sessions; track s.id) {
              <li><a [routerLink]="['/practice/sessions', s.id]">
                <span class="main"><strong>{{ s.topic ?? s.subject?.name ?? 'Mixed practice' }}</strong><span>{{ s.totalQuestions }} questions · {{ when(s.startedAt) }}@if (s.includesDemo) { · demo }</span></span>
                <span class="side">@if (s.status === 'submitted') { <strong>{{ s.scorePercent }}%</strong><span>{{ s.correct }} correct</span> } @else { <strong class="open">In progress</strong><span>Resume</span> }</span>
              </a></li>
            }
          </ul>
        }
      }
    }
    <p><a class="back" routerLink="/practice">Back to Practice</a></p>
  `,
  styles: `
    :host { display: grid; gap: 16px; max-width: var(--page-max); margin: 0 auto; padding: 20px clamp(14px, 4vw, 40px) 32px; } .list { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
    a { display: flex; justify-content: space-between; gap: 12px; padding: 14px 16px; border: 1px solid #e4e5df; border-radius: 14px; background: #fff; color: inherit; text-decoration: none; }
    .main, .side { display: grid; gap: 2px; min-width: 0; } .side { text-align: right; } .main > span, .side span { color: #74786e; font-size: 12px; } .open { color: #e95418; } .back { color: #e95418; font-weight: 700; border: 0; padding: 0; display: inline; }
  `,
})
export class PracticeHistoryPage implements OnInit {
  protected readonly practice = inject(PracticeService);
  protected when = (iso: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
  ngOnInit(): void { void this.practice.loadHistory(); }
}
