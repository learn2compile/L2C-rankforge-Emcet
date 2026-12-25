import { MathTextComponent } from '../../../../shared/components/math-text/math-text.component';
import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AsyncAction } from '../../../../core/utils/async-resource';
import { EmptyStateComponent, ErrorStateComponent, LoadingStateComponent } from '../../../../shared/components/feedback/feedback-states.component';
import { NoticeComponent } from '../../../../shared/components/notice/notice.component';
import { PageHeaderComponent } from '../../../../shared/components/page-header/page-header.component';
import { BookmarkItem } from '../../models/practice.model';
import { PracticeService } from '../../services/practice.service';

/** Screen: questions the student saved. Shows the question text only; answers and explanations are in the session review. */
@Component({
  selector: 'app-practice-bookmarks-page',
  standalone: true,
  imports: [MathTextComponent, RouterLink, NoticeComponent, PageHeaderComponent, LoadingStateComponent, ErrorStateComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header eyebrow="Practice" title="Saved questions" description="Questions you saved while reviewing a session." />
    @if (remove.error()) { <app-notice variant="error">{{ remove.error() }}</app-notice> }
    @switch (practice.bookmarks.status()) {
      @case ('loading') { <app-loading-state label="Loading saved questions" [count]="3" /> }
      @case ('error') { <app-error-state [message]="practice.bookmarks.error()" (retry)="practice.bookmarks.reload()" /> }
      @case ('ready') {
        @if (practice.bookmarks.data()!.bookmarks.length === 0) { <app-empty-state title="Nothing saved yet" message="When you review a finished session, choose “Save this question” to keep it here." /> }
        @else {
          <ul class="list">
            @for (b of practice.bookmarks.data()!.bookmarks; track b.questionId) {
              <li><p class="meta">{{ b.subject.name }} · {{ b.topic }}@if (b.isDemo) { · demo }</p><p class="stem"><app-math [text]="b.stem" /></p>
                <button type="button" [disabled]="remove.pending()" (click)="remove.run(b)">Remove</button></li>
            }
          </ul>
        }
      }
    }
    <p><a class="back" routerLink="/practice">Back to Practice</a></p>
  `,
  styles: `
    :host { display: grid; gap: 16px; max-width: var(--page-max); margin: 0 auto; padding: 20px clamp(14px, 4vw, 40px) 32px; } .list { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
    li { border: 1px solid #e4e5df; border-radius: 14px; padding: 14px 16px; background: #fff; display: grid; gap: 6px; } .meta { margin: 0; color: #74786e; font-size: 12px; } .stem { margin: 0; font-weight: 700; line-height: 1.5; }
    button { justify-self: start; min-height: 40px; padding: 0 14px; border: 1px solid #d8d9d2; border-radius: 10px; background: #fff; font-weight: 700; cursor: pointer; } .back { color: #e95418; font-weight: 700; }
  `,
})
export class PracticeBookmarksPage implements OnInit {
  protected readonly practice = inject(PracticeService);
  protected readonly remove = new AsyncAction(async (b: BookmarkItem) => { await this.practice.removeBookmark(b.questionId); await this.practice.bookmarks.reload(); }, (e) => this.practice.errorMessage(e));
  ngOnInit(): void { void this.practice.loadBookmarks(); }
}
