import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ErrorStateComponent, LoadingStateComponent } from '../../../../shared/components/feedback/feedback-states.component';
import { NoticeComponent } from '../../../../shared/components/notice/notice.component';
import { PageHeaderComponent } from '../../../../shared/components/page-header/page-header.component';
import { StatusPillComponent } from '../../../../shared/components/status-pill/status-pill.component';
import { MockTestsService } from '../../services/mock-tests.service';

/** Screen: instructions for one mock test, then Start. Nothing starts until the student presses the button. */
@Component({
  selector: 'app-mock-test-detail-page',
  standalone: true,
  imports: [RouterLink, NoticeComponent, PageHeaderComponent, StatusPillComponent, LoadingStateComponent, ErrorStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <p class="back"><a routerLink="/mock-tests">&larr; All mock tests</a></p>
      @switch (mocks.detail.status()) {
        @case ('loading') { <app-loading-state label="Loading test" [count]="2" /> }
        @case ('error') { <app-error-state title="Could not load this test" [message]="mocks.detail.error()" (retry)="mocks.detail.reload()" /> }
        @case ('ready') {
          @let d = mocks.detail.data()!; @let t = d.test;
          <app-page-header eyebrow="Mock test" [title]="t.title" [description]="t.description ?? ''" />
          <div class="pills">
            @if (t.usesDemoQuestions) { <app-status-pill variant="warning">Demo</app-status-pill> }
            @if (t.isOfficialPattern) { <app-status-pill variant="success">EAPCET paper pattern</app-status-pill> } @else { <app-status-pill>Not the official pattern</app-status-pill> }
          </div>
          @if (t.usesDemoQuestions) {
            <app-notice variant="info" title="Development content">This test uses generated questions that no subject expert has reviewed. Use it to try the screens, not to judge your preparation.</app-notice>
          }
          <dl class="facts">
            <div><dt>Questions</dt><dd>{{ t.totalQuestions }}</dd></div>
            <div><dt>Time</dt><dd>{{ t.durationMinutes }} minutes</dd></div>
            <div><dt>Correct answer</dt><dd>+{{ t.marksCorrect }}</dd></div>
            <div><dt>Wrong answer</dt><dd>{{ t.marksIncorrect > 0 ? '−' + t.marksIncorrect : 'No penalty' }}</dd></div>
          </dl>
          <table class="sections"><caption class="sr">Sections</caption><thead><tr><th>Section</th><th>Questions</th></tr></thead>
            <tbody>@for (s of t.sections; track s.subject) { <tr><td>{{ s.name }}</td><td>{{ s.questions }}</td></tr> }</tbody></table>
          @if (d.instructions.length) { <h2>Instructions</h2><ul>@for (i of d.instructions; track i) { <li>{{ i }}</li> }</ul> }
          <h2>How it works</h2>
          <ul>@for (r of d.rules; track r) { <li>{{ r }}</li> }</ul>
          @if (!t.startable) { <app-notice variant="pending" title="Not ready">{{ t.unavailableReason }}</app-notice> }
          @if (error()) { <app-notice variant="error" title="Could not start">{{ error() }}</app-notice> }
          <div class="actions">
            @if (t.openAttempt; as open) { <a class="btn primary" [routerLink]="['/exam', open.id]">Resume your exam</a> }
            @else if (t.startable) {
              <label class="declare"><input type="checkbox" [checked]="agreed()" (change)="agreed.set(!agreed())" /> I have read and understood the instructions. I will stay on the exam screen in full screen until I submit.</label>
              <button type="button" class="btn primary" [disabled]="starting() || !agreed()" (click)="start()">{{ starting() ? 'Opening the exam…' : 'I am ready to begin' }}</button>
            }
          </div>
        }
      }
    </div>`,
  styles: `:host { display: block; } .page { max-width: var(--page-narrow); margin: 0 auto; padding: 16px clamp(14px,4vw,40px) 96px; display: grid; gap: 16px; }
    .back a { color: #e95418; font-weight: 700; text-decoration: none; display: inline-flex; min-height: 44px; align-items: center; }
    .pills { display: flex; gap: 6px; flex-wrap: wrap; } h2 { margin: 6px 0 0; font-size: 17px; } ul { margin: 0; padding-left: 20px; display: grid; gap: 8px; line-height: 1.6; font-size: 14px; }
    .facts { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 0; div { padding: 12px; border: 1px solid #e8e9e2; border-radius: 12px; background: #fff; } dt { font-size: 12px; color: #85887e; text-transform: uppercase; } dd { margin: 2px 0 0; font-weight: 800; } }
    .sections { border-collapse: collapse; width: 100%; font-size: 14px; th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #e8e9e2; } } .sr { position: absolute; left: -9999px; }
    .declare { display: flex; gap: 10px; align-items: flex-start; font-size: 14px; line-height: 1.5; input { width: 22px; height: 22px; flex: none; margin-top: 1px; } } .actions { display: grid; gap: 12px; }
    .btn { display: inline-flex; align-items: center; justify-content: center; min-height: 48px; padding: 0 28px; border-radius: 12px; font: 800 15px inherit; text-decoration: none; border: 0; cursor: pointer; &.primary { background: #e95418; color: #fff; } &:disabled { opacity: .6; } &:focus-visible { outline: 3px solid #ffb18b; } }`,
})
export class MockTestDetailPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private code = '';
  protected readonly mocks = inject(MockTestsService);
  private readonly router = inject(Router);
  protected readonly starting = signal(false);
  protected readonly error = signal('');
  protected readonly agreed = signal(false);

  ngOnInit(): void { this.code = this.route.snapshot.paramMap.get('code') ?? ''; void this.mocks.loadDetail(this.code); }

  protected async start(): Promise<void> {
    if (this.starting()) return;
    this.starting.set(true); this.error.set('');
    try {
      const out = await this.mocks.start(this.code);
      await this.router.navigate(['/exam', out.attempt.id]);
    } catch (e) { this.error.set(this.mocks.errorMessage(e)); }
    finally { this.starting.set(false); }
  }
}
