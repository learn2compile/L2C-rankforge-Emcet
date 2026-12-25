import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EmptyStateComponent, ErrorStateComponent, LoadingStateComponent } from '../../../../shared/components/feedback/feedback-states.component';
import { PageHeaderComponent } from '../../../../shared/components/page-header/page-header.component';
import { MockTestsService } from '../../services/mock-tests.service';

/** Screen: every mock test attempt, newest first. Unfinished ones can be resumed. */
@Component({
  selector: 'app-mock-history-page',
  standalone: true,
  imports: [RouterLink, DatePipe, PageHeaderComponent, LoadingStateComponent, ErrorStateComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <p class="back"><a routerLink="/mock-tests">&larr; All mock tests</a></p>
      <app-page-header eyebrow="Mock tests" title="Mock test history" description="Every attempt you started." />
      @switch (mocks.history.status()) {
        @case ('loading') { <app-loading-state label="Loading history" [count]="3" /> }
        @case ('error') { <app-error-state [message]="mocks.history.error()" (retry)="mocks.history.reload()" /> }
        @case ('ready') {
          @if (mocks.history.data()!.attempts.length === 0) { <app-empty-state title="No attempts yet" message="Start a mock test and it will appear here." /> }
          @else {
            <ul class="list">
              @for (a of mocks.history.data()!.attempts; track a.id) {
                <li><a [routerLink]="[a.status === 'in_progress' ? '/exam' : '/mock-tests/attempts', a.id]">
                  <span class="main"><strong>{{ a.title }}</strong><span>{{ a.startedAt | date: 'd MMM y, h:mm a' }}@if (a.includesDemo) { · demo }@if (a.autoSubmitted) { · auto-submitted }</span></span>
                  <span class="side">@if (a.status === 'submitted') { <strong>{{ a.score }} / {{ a.maxScore }}</strong><span>{{ a.correct }} of {{ a.totalQuestions }} correct</span> } @else { <strong class="open">In progress</strong><span>Resume</span> }</span>
                </a></li>
              }
            </ul>
          }
        }
      }
    </div>`,
  styles: `:host { display: block; } .page { max-width: var(--page-max); margin: 0 auto; padding: 16px clamp(14px,4vw,40px) 96px; display: grid; gap: 14px; }
    .back a { color: #e95418; font-weight: 700; text-decoration: none; display: inline-flex; min-height: 44px; align-items: center; }
    .list { margin: 0; padding: 0; list-style: none; display: grid; gap: 10px; } a { display: flex; justify-content: space-between; gap: 12px; padding: 14px 16px; border: 1px solid #e8e9e2; border-radius: 14px; background: #fff; color: inherit; text-decoration: none; min-height: 56px; }
    .main, .side { display: grid; gap: 2px; font-size: 13px; color: #74786e; } .side { text-align: right; } strong { color: #25271f; font-size: 15px; } .open { color: #e95418; }`,
})
export class MockHistoryPage implements OnInit {
  protected readonly mocks = inject(MockTestsService);
  ngOnInit(): void { void this.mocks.loadHistory(); }
}
