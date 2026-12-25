import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ErrorStateComponent, LoadingStateComponent } from '../../../../shared/components/feedback/feedback-states.component';
import { MathTextComponent } from '../../../../shared/components/math-text/math-text.component';
import { NoticeComponent } from '../../../../shared/components/notice/notice.component';
import { PageHeaderComponent } from '../../../../shared/components/page-header/page-header.component';
import { MockAttemptDetail, MockQuestion } from '../../models/mock-test.model';
import { MockTestsService } from '../../services/mock-tests.service';
import { formatDuration } from './mock-attempt.logic';

type Filter = 'all' | 'wrong' | 'skipped' | 'correct';

/**
 * Screen: the result and review of a submitted mock test. An attempt that is still open is not shown here; it belongs in the
 * full-screen exam room, so the student is sent there. The answer key arrives from the server only after submission.
 */
@Component({
  selector: 'app-mock-attempt-page',
  standalone: true,
  imports: [RouterLink, MathTextComponent, NoticeComponent, PageHeaderComponent, LoadingStateComponent, ErrorStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './mock-attempt.html',
  styleUrl: './mock-attempt.scss',
})
export class MockAttemptPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly mocks = inject(MockTestsService);

  protected readonly detail = signal<MockAttemptDetail | null>(null);
  protected readonly loadError = signal('');
  protected readonly filter = signal<Filter>('all');
  private attemptId = '';

  protected readonly filters: readonly { id: Filter; label: string }[] = [
    { id: 'all', label: 'All' }, { id: 'wrong', label: 'Wrong' }, { id: 'skipped', label: 'Skipped' }, { id: 'correct', label: 'Correct' },
  ];
  protected readonly status = computed(() => (this.loadError() ? 'error' : this.detail() ? 'ready' : 'loading'));
  protected readonly questions = computed(() => this.detail()?.questions ?? []);
  protected readonly spent = computed(() => formatDuration(this.detail()?.result?.timeSpentSec ?? 0));
  protected readonly reviewed = computed(() => {
    const f = this.filter(); const list = this.questions();
    return f === 'all' ? list : list.filter((q) => this.verdict(q) === (f === 'wrong' ? 'wrong' : f));
  });

  ngOnInit(): void { this.attemptId = this.route.snapshot.paramMap.get('attemptId') ?? ''; void this.load(); }

  protected async load(): Promise<void> {
    this.loadError.set('');
    try {
      const data = await this.mocks.attempt(this.attemptId);
      if (data.attempt.status === 'in_progress') { await this.router.navigate(['/exam', this.attemptId], { replaceUrl: true }); return; }
      this.detail.set(data);
    } catch (e) { this.loadError.set(this.mocks.errorMessage(e)); }
  }

  protected subjectName(code: string): string { return this.detail()?.attempt.sections.find((s) => s.subject === code)?.name ?? code; }
  protected letter(position: number): string { return String.fromCharCode(64 + position); }
  protected verdict(q: MockQuestion): 'correct' | 'wrong' | 'skipped' { return q.selectedPosition === null ? 'skipped' : q.isCorrect ? 'correct' : 'wrong'; }
  protected verdictLabel(q: MockQuestion): string { return { correct: 'Correct', wrong: 'Wrong', skipped: 'Skipped' }[this.verdict(q)]; }
}
