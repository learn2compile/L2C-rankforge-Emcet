import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AsyncAction } from '../../../../core/utils/async-resource';
import { NetworkStatusService } from '../../../../core/services/network-status.service';
import { ErrorStateComponent, LoadingStateComponent } from '../../../../shared/components/feedback/feedback-states.component';
import { NoticeComponent } from '../../../../shared/components/notice/notice.component';
import { PageHeaderComponent } from '../../../../shared/components/page-header/page-header.component';
import { MathTextComponent } from '../../../../shared/components/math-text/math-text.component';
import { PracticeQuestion, PracticeSessionDetail } from '../../models/practice.model';
import { PracticeService } from '../../services/practice.service';

type SaveState = 'saved' | 'saving' | 'failed';
type ReviewFilter = 'all' | 'wrong' | 'unanswered' | 'saved';

/**
 * Screen: one practice session. While it is in progress it shows one question at a time and saves every choice to the server as
 * it is made, so a refresh, a lost connection or closing the tab never loses answers. After submit the same address shows the
 * score and a full review. Answer keys and explanations only exist in the response after submit; this page cannot show them earlier.
 */
@Component({
  selector: 'app-practice-session-page',
  standalone: true,
  imports: [RouterLink, MathTextComponent, NoticeComponent, PageHeaderComponent, LoadingStateComponent, ErrorStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (loading()) { <app-loading-state label="Loading your session" [count]="2" /> }
    @else if (loadError() && !detail()) { <app-error-state [message]="loadError()" (retry)="load()" /> }

    @if (detail(); as d) {
      @if (d.session.status === 'in_progress') {
        <app-page-header eyebrow="Practice" [title]="title()" [description]="'Question ' + (index() + 1) + ' of ' + d.questions.length + ' · ' + answeredCount() + ' answered'" />
        @if (d.session.includesDemo) { <app-notice variant="info">This session can include demo questions. They are sample content, not exam material.</app-notice> }
        @if (!network.online()) { <app-notice variant="info">You are offline. Your choices are kept on this page and will be saved when you reconnect.</app-notice> }

        <nav class="palette" aria-label="Question palette">
          @for (q of d.questions; track q.position; let i = $index) {
            <button type="button" [class.current]="i === index()" [class.answered]="q.selectedPosition !== null" [class.failed]="saveState()[q.position] === 'failed'" [attr.aria-current]="i === index() ? 'step' : null" [attr.aria-label]="'Question ' + (i + 1) + (q.selectedPosition !== null ? ', answered' : ', not answered')" (click)="go(i)">{{ i + 1 }}</button>
          }
        </nav>

        @if (current(); as q) {
          <article class="question">
            <p class="meta">{{ q.topic }}@if (q.difficulty) { · {{ q.difficulty }} } @if (q.isDemo) { · <strong>demo</strong> }</p>
            <h2 class="stem"><app-math [text]="q.stem" /></h2>
            <ul class="options" role="radiogroup" [attr.aria-label]="'Options for question ' + (index() + 1)">
              @for (o of q.options; track o.position) {
                <li><button type="button" role="radio" [attr.aria-checked]="q.selectedPosition === o.position" [class.selected]="q.selectedPosition === o.position" (click)="choose(q, o.position)"><span class="letter">{{ letter(o.position) }}</span><span><app-math [text]="o.body" /></span></button></li>
              }
            </ul>
            <p class="savebar" role="status">
              @switch (saveState()[q.position]) {
                @case ('saving') { Saving… }
                @case ('failed') { <span class="bad">Not saved yet.</span> <button type="button" class="link" (click)="retrySave(q)">Retry</button> }
                @default { @if (q.selectedPosition !== null) { Saved } }
              }
              @if (q.selectedPosition !== null) { <button type="button" class="link" (click)="choose(q, null)">Clear answer</button> }
            </p>
          </article>
        }

        <div class="nav">
          <button type="button" class="secondary" [disabled]="index() === 0" (click)="go(index() - 1)">Previous</button>
          @if (index() < d.questions.length - 1) { <button type="button" class="primary" (click)="go(index() + 1)">Next</button> }
          @else { <button type="button" class="primary" (click)="askSubmit()">Review and submit</button> }
        </div>
        @if (index() < d.questions.length - 1) { <p class="hint"><button type="button" class="link" (click)="askSubmit()">Finish and submit now</button></p> }

        @if (confirming()) {
          <section class="confirm" role="alertdialog" aria-label="Submit practice session">
            <h2>Submit this session?</h2>
            <p>{{ answeredCount() }} of {{ d.questions.length }} answered@if (unansweredCount() > 0) { . {{ unansweredCount() }} unanswered will count as skipped}. You cannot change answers after submitting.</p>
            @if (pendingSaves()) { <app-notice variant="pending">Some choices are still saving. Wait a moment, or retry any that failed, then submit.</app-notice> }
            @if (submitAction.error()) { <app-notice variant="error" title="Could not submit">{{ submitAction.error() }} Your answers are safe. Try again.</app-notice> }
            <div class="nav">
              <button type="button" class="secondary" (click)="confirming.set(false)">Keep practising</button>
              <button type="button" class="primary" [disabled]="submitAction.pending() || pendingSaves() || !network.online()" (click)="submit()">{{ submitAction.pending() ? 'Submitting…' : 'Submit' }}</button>
            </div>
          </section>
        }
      } @else {
        @let r = d.result!;
        <app-page-header eyebrow="Results" title="Practice complete" [description]="title()" />
        <section class="score" aria-label="Your result">
          <p class="big">{{ r.scorePercent }}%</p>
          <p>{{ r.correct }} correct · {{ r.incorrect }} wrong · {{ r.unanswered }} skipped</p>
          @if (r.xpAwarded > 0) { <p class="xp">+{{ r.xpAwarded }} XP</p> }
        </section>
        <div class="tabs" role="tablist" aria-label="Review filter">
          @for (f of filters; track f.id) { <button type="button" role="tab" [attr.aria-selected]="filter() === f.id" [class.on]="filter() === f.id" (click)="filter.set(f.id)">{{ f.label }}</button> }
        </div>
        @if (bookmarkAction.error()) { <app-notice variant="error">{{ bookmarkAction.error() }}</app-notice> }
        <ol class="review">
          @for (q of reviewed(); track q.position) {
            <li [class.right]="q.isCorrect" [class.wrong]="q.isCorrect === false" [class.skipped]="q.selectedPosition === null">
              <p class="meta">Question {{ q.position }} · {{ q.topic }}@if (q.isDemo) { · <strong>demo</strong> } · <strong>{{ verdict(q) }}</strong></p>
              <h3 class="stem"><app-math [text]="q.stem" /></h3>
              <ul class="options">
                @for (o of q.options; track o.position) {
                  <li [class.correct]="o.position === q.correctPosition" [class.yours]="o.position === q.selectedPosition && o.position !== q.correctPosition"><span class="letter">{{ letter(o.position) }}</span><span><app-math [text]="o.body" /></span>
                    @if (o.position === q.correctPosition) { <em>Correct answer</em> } @else if (o.position === q.selectedPosition) { <em>Your answer</em> }</li>
                }
              </ul>
              @if (q.explanation) { <p class="why"><strong>Why: </strong><app-math [text]="q.explanation" /></p> }
              <button type="button" class="link" [attr.aria-pressed]="q.bookmarked" (click)="toggleBookmark(q)">{{ q.bookmarked ? 'Saved. Remove from saved' : 'Save this question' }}</button>
            </li>
          } @empty { <li class="none">Nothing in this view.</li> }
        </ol>
        <p class="nav"><a class="primary" routerLink="/practice">Practise again</a> <a class="secondary" routerLink="/practice/history">History</a></p>
      }
    }
  `,
  styles: `
    :host { display: grid; gap: 16px; max-width: var(--page-narrow); margin: 0 auto; padding: 20px clamp(14px, 4vw, 40px) 40px; }
    .palette { display: flex; flex-wrap: wrap; gap: 6px; } .palette button { width: 40px; height: 40px; border-radius: 10px; border: 1px solid #d8d9d2; background: #fff; font-weight: 700; cursor: pointer; }
    .palette .answered { background: #fff1ea; border-color: #f4b89c; } .palette .current { outline: 3px solid #22241f; outline-offset: 1px; } .palette .failed { border-color: #d94b4b; background: #fdecec; }
    .question { display: grid; gap: 12px; } .meta { margin: 0; color: #74786e; font-size: 13px; } .stem { margin: 0; font-size: 18px; line-height: 1.5; font-weight: 700; }
    .options { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
    .options button { width: 100%; min-height: 52px; display: flex; gap: 12px; align-items: flex-start; text-align: left; padding: 12px 14px; border: 1px solid #d8d9d2; border-radius: 12px; background: #fff; font-size: 15px; cursor: pointer; }
    .options button.selected { border-color: #e95418; background: #fff1ea; } .letter { flex: none; width: 26px; height: 26px; border-radius: 50%; background: #efefe9; display: grid; place-items: center; font-weight: 800; font-size: 13px; }
    .savebar { margin: 0; font-size: 13px; color: #62665c; min-height: 22px; display: flex; gap: 12px; align-items: center; } .bad { color: #d94b4b; font-weight: 700; }
    .link { border: 0; background: none; color: #e95418; font-weight: 700; cursor: pointer; padding: 6px 0; font-size: inherit; } .hint { margin: 0; }
    .nav { display: flex; gap: 10px; flex-wrap: wrap; margin: 0; } .primary, .secondary { min-height: 46px; padding: 0 20px; border-radius: 12px; font-weight: 800; cursor: pointer; display: inline-flex; align-items: center; text-decoration: none; }
    .primary { border: 0; background: #e95418; color: #fff; } .secondary { border: 1px solid #d8d9d2; background: #fff; color: #22241f; } button:disabled { opacity: .5; cursor: not-allowed; }
    .confirm { border: 2px solid #22241f; border-radius: 16px; padding: 16px; display: grid; gap: 10px; background: #fff; } .confirm h2 { margin: 0; font-size: 17px; } .confirm p { margin: 0; }
    .score { text-align: center; border: 1px solid #e4e5df; border-radius: 18px; padding: 20px; background: #fff; } .score p { margin: 4px 0; } .big { font-size: 48px; font-weight: 900; } .xp { font-weight: 800; color: #16794f; }
    .tabs { display: flex; gap: 6px; flex-wrap: wrap; } .tabs button { min-height: 40px; padding: 0 14px; border-radius: 999px; border: 1px solid #d8d9d2; background: #fff; font-weight: 700; cursor: pointer; } .tabs .on { background: #22241f; color: #fff; border-color: #22241f; }
    .review { list-style: none; margin: 0; padding: 0; display: grid; gap: 14px; } .review > li { border: 1px solid #e4e5df; border-left: 5px solid #bdbfb5; border-radius: 14px; padding: 14px; background: #fff; display: grid; gap: 8px; }
    .review > li.right { border-left-color: #16794f; } .review > li.wrong { border-left-color: #d94b4b; }
    .review .options li { display: flex; gap: 10px; align-items: flex-start; padding: 8px 10px; border-radius: 10px; font-size: 14px; } .review .options li em { margin-left: auto; font-size: 12px; font-style: normal; font-weight: 800; }
    .review .options .correct { background: #e8f6ee; } .review .options .yours { background: #fdecec; } .why { margin: 0; font-size: 14px; color: #3c3f37; } .none { text-align: center; color: #74786e; }
  `,
})
export class PracticeSessionPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly practice = inject(PracticeService);
  protected readonly network = inject(NetworkStatusService);

  protected readonly detail = signal<PracticeSessionDetail | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadError = signal('');
  protected readonly index = signal(0);
  protected readonly confirming = signal(false);
  protected readonly filter = signal<ReviewFilter>('all');
  protected readonly saveState = signal<Record<number, SaveState>>({});
  protected readonly filters: { id: ReviewFilter; label: string }[] = [{ id: 'all', label: 'All' }, { id: 'wrong', label: 'Wrong' }, { id: 'unanswered', label: 'Skipped' }, { id: 'saved', label: 'Saved' }];

  private sessionId = '';
  /** Latest choice per question. A save that finishes after a newer choice was made is ignored, so the last click always wins. */
  private readonly latest = new Map<number, number | null>();

  protected readonly current = computed<PracticeQuestion | null>(() => this.detail()?.questions[this.index()] ?? null);
  protected readonly answeredCount = computed(() => this.detail()?.questions.filter((q) => q.selectedPosition !== null).length ?? 0);
  protected readonly unansweredCount = computed(() => (this.detail()?.questions.length ?? 0) - this.answeredCount());
  protected readonly pendingSaves = computed(() => Object.values(this.saveState()).some((s) => s !== 'saved'));
  protected readonly reviewed = computed(() => {
    const questions = this.detail()?.questions ?? [];
    switch (this.filter()) {
      case 'wrong': return questions.filter((q) => q.isCorrect === false);
      case 'unanswered': return questions.filter((q) => q.selectedPosition === null);
      case 'saved': return questions.filter((q) => q.bookmarked);
      default: return questions;
    }
  });

  protected readonly submitAction = new AsyncAction(async () => { this.apply(await this.practice.submit(this.sessionId)); this.confirming.set(false); }, (e) => this.practice.errorMessage(e));
  protected readonly bookmarkAction = new AsyncAction(async (q: PracticeQuestion) => this.flipBookmark(q), (e) => this.practice.errorMessage(e));

  protected letter = (position: number) => String.fromCharCode(64 + position);
  protected title = () => { const s = this.detail()?.session; return s ? (s.topic?.name ?? s.subject?.name ?? 'Mixed practice') : 'Practice'; };
  protected verdict = (q: PracticeQuestion) => (q.selectedPosition === null ? 'Skipped' : q.isCorrect ? 'Correct' : 'Wrong');

  ngOnInit(): void { this.sessionId = this.route.snapshot.paramMap.get('sessionId') ?? ''; void this.load(); }

  protected async load(): Promise<void> {
    this.loading.set(true); this.loadError.set('');
    try { this.apply(await this.practice.session(this.sessionId)); this.resumeAt(); }
    catch (error) { this.loadError.set(this.practice.errorMessage(error)); }
    finally { this.loading.set(false); }
  }
  private apply(next: PracticeSessionDetail): void { this.detail.set(next); }
  /** Reopening a session lands on the first question not yet answered, so the student continues where they stopped. */
  private resumeAt(): void { const d = this.detail(); const first = d?.questions.findIndex((q) => q.selectedPosition === null) ?? -1; this.index.set(d?.session.status === 'in_progress' && first > 0 ? first : 0); }

  protected go(i: number): void { const n = this.detail()?.questions.length ?? 0; if (i >= 0 && i < n) { this.index.set(i); this.confirming.set(false); } }
  protected askSubmit(): void { this.submitAction.clearError(); this.confirming.set(true); }

  protected choose(q: PracticeQuestion, selected: number | null): void {
    this.patch(q.position, (item) => ({ ...item, selectedPosition: selected }));
    this.latest.set(q.position, selected);
    void this.save(q.position, selected);
  }
  protected retrySave(q: PracticeQuestion): void { void this.save(q.position, q.selectedPosition); }
  private async save(position: number, selected: number | null): Promise<void> {
    this.saveState.update((s) => ({ ...s, [position]: 'saving' }));
    try {
      await this.practice.saveAnswer(this.sessionId, position, selected);
      if (this.latest.get(position) === selected) this.saveState.update((s) => ({ ...s, [position]: 'saved' }));
    } catch {
      if (this.latest.get(position) === selected) this.saveState.update((s) => ({ ...s, [position]: 'failed' }));
    }
  }
  private patch(position: number, change: (q: PracticeQuestion) => PracticeQuestion): void {
    this.detail.update((d) => d && { ...d, questions: d.questions.map((q) => (q.position === position ? change(q) : q)) });
  }

  protected async submit(): Promise<void> { await this.submitAction.run(); }

  protected async toggleBookmark(q: PracticeQuestion): Promise<void> { await this.bookmarkAction.run(q); }
  private async flipBookmark(q: PracticeQuestion): Promise<void> {
    const want = !q.bookmarked;
    this.patch(q.position, (item) => ({ ...item, bookmarked: want }));
    try { await (want ? this.practice.addBookmark(q.questionId) : this.practice.removeBookmark(q.questionId)); }
    catch (error) { this.patch(q.position, (item) => ({ ...item, bookmarked: !want })); throw error; }
  }
}
