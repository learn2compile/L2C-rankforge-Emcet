import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AsyncAction } from '../../../../core/utils/async-resource';
import { EmptyStateComponent, ErrorStateComponent, LoadingStateComponent } from '../../../../shared/components/feedback/feedback-states.component';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { NoticeComponent } from '../../../../shared/components/notice/notice.component';
import { PageHeaderComponent } from '../../../../shared/components/page-header/page-header.component';
import { SubjectBadgeComponent } from '../../../../shared/components/subject-badge/subject-badge.component';
import { SyllabusService } from '../../../learning/services/syllabus.service';
import { Difficulty, PracticeSessionDetail, StartPracticeRequest } from '../../models/practice.model';
import { PracticeService } from '../../services/practice.service';

/**
 * Screen: Practice home. Starts a practice session (the server picks the questions), resumes an unfinished one, and links to
 * history and saved questions. It also shows real syllabus progress and how many verified questions the bank holds per subject.
 */
@Component({
  selector: 'app-practice-home-page',
  standalone: true,
  imports: [RouterLink, IconComponent, NoticeComponent, PageHeaderComponent, SubjectBadgeComponent, LoadingStateComponent, ErrorStateComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './practice-home.html',
  styleUrl: './practice-home.scss',
})
export class PracticeHomePage implements OnInit {
  protected readonly syllabus = inject(SyllabusService);
  protected readonly practice = inject(PracticeService);

  private readonly router = inject(Router);
  protected readonly counts_options = [5, 10, 15, 20] as const;
  protected readonly subject = signal('');
  protected readonly count = signal(10);
  protected readonly chapter = signal('');
  protected readonly difficulty = signal<'' | Difficulty>('');
  private readonly demoChoice = signal<boolean | null>(null);
  /** Demo questions are ticked automatically when they are the only questions there are (still labelled as sample content); the student can untick them. */
  protected readonly includeDemo = computed(() => this.demoChoice() ?? this.demoOnly());
  protected readonly starting = new AsyncAction(async (request: StartPracticeRequest): Promise<PracticeSessionDetail> => this.practice.start(request), (e) => this.practice.errorMessage(e));

  /** The student's newest unfinished session, if any, so they can carry on instead of starting over. */
  protected readonly unfinished = computed(() => this.practice.history.data()?.sessions.find((s) => s.status === 'in_progress') ?? null);
  /** Subjects that have something to practise: verified questions, or demo ones the student may opt into. */
  protected readonly startable = computed(() => (this.practice.overview.data()?.subjects ?? []).filter((s) => s.questionsAvailable > 0 || s.demoQuestionsAvailable > 0));
  /** Chapters of the chosen subject that have questions the student can actually get (demo ones only when the box is ticked). */
  protected readonly chapterChoices = computed(() => {
    const chosen = this.counts().get(this.subject());
    if (!chosen) return [];
    return (chosen.chapters ?? []).map((c) => ({ id: c.id, label: `${c.code ? c.code + ' · ' : ''}${c.name}`, count: c.questionsAvailable + (this.includeDemo() ? c.demoQuestionsAvailable : 0) })).filter((c) => c.count > 0);
  });
  protected readonly demoAvailable = computed(() => (this.practice.overview.data()?.questionBank.demoQuestionsAvailable ?? 0) > 0);
  protected readonly nothingToPractise = computed(() => this.practice.overview.status() === 'ready' && this.startable().length === 0);

  /** Question counts by subject code. Empty if the count could not be loaded; the rest of the page still works. */
  protected readonly counts = computed(() => new Map((this.practice.overview.data()?.subjects ?? []).map((s) => [s.code, s])));
  protected readonly countsFailed = computed(() => this.practice.overview.status() === 'error');
  /** True when the bank holds only demo (sample) questions, so the page can say they are not exam material. */
  protected readonly demoOnly = computed(() => {
    const bank = this.practice.overview.data()?.questionBank;
    return !!bank && bank.questionsAvailable === 0 && bank.demoQuestionsAvailable > 0;
  });

  ngOnInit(): void { void this.syllabus.loadOverview(); void this.practice.loadOverview(); void this.practice.loadHistory(); }
  protected reload(): void { void this.syllabus.loadOverview(); }

  protected questionsLabel(code: string): string {
    const subject = this.counts().get(code);
    if (!subject) return this.countsFailed() ? 'Question count unavailable' : 'Checking the question bank…';
    const real = subject.questionsAvailable; const demo = subject.demoQuestionsAvailable;
    if (real === 0 && demo === 0) return 'Practice questions: not available yet';
    const parts: string[] = [];
    if (real > 0) parts.push(`${real} verified ${real === 1 ? 'question' : 'questions'}`);
    if (demo > 0) parts.push(`${demo} demo ${demo === 1 ? 'question' : 'questions'}`);
    return `${parts.join(' + ')} in the bank`;
  }

  protected pick(event: Event, target: 'subject' | 'count' | 'difficulty' | 'chapter'): void {
    const value = (event.target as HTMLSelectElement).value;
    if (target === 'count') this.count.set(Number(value));
    else if (target === 'subject') { this.subject.set(value); this.chapter.set(''); }
    else if (target === 'chapter') this.chapter.set(value);
    else this.difficulty.set(value as '' | Difficulty);
  }
  protected setDemo(value: boolean): void { this.demoChoice.set(value); }
  protected async start(): Promise<void> {
    const request: StartPracticeRequest = { count: this.count(), ...(this.subject() ? { subject: this.subject() } : {}), ...(this.chapter() && this.chapterChoices().some((c) => String(c.id) === this.chapter()) ? { chapterId: Number(this.chapter()) } : {}), ...(this.difficulty() ? { difficulty: this.difficulty() as Difficulty } : {}), ...(this.includeDemo() ? { includeDemo: true } : {}) };
    const created = await this.starting.run(request);
    if (created) await this.router.navigate(['/practice/sessions', created.session.id]);
  }
}
