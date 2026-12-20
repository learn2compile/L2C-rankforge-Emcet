import { ChangeDetectionStrategy, Component, OnInit, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EmptyStateComponent, ErrorStateComponent, LoadingStateComponent } from '../../../../shared/components/feedback/feedback-states.component';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { NoticeComponent } from '../../../../shared/components/notice/notice.component';
import { PageHeaderComponent } from '../../../../shared/components/page-header/page-header.component';
import { StatusPillComponent } from '../../../../shared/components/status-pill/status-pill.component';
import { SubjectBadgeComponent } from '../../../../shared/components/subject-badge/subject-badge.component';
import { SyllabusService } from '../../../learning/services/syllabus.service';
import { PracticeService } from '../../services/practice.service';

interface PracticeMode { title: string; description: string }

/**
 * Screen: Practice home. Practice sessions are not built yet, so the page does not offer one. It shows the student's real
 * syllabus progress, how many verified questions the bank holds per subject (from /practice/overview), links to what can
 * be done today (study the topics), and lists the planned practice modes as information, not as buttons.
 */
@Component({
  selector: 'app-practice-home-page',
  standalone: true,
  imports: [RouterLink, IconComponent, NoticeComponent, PageHeaderComponent, StatusPillComponent, SubjectBadgeComponent, LoadingStateComponent, ErrorStateComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './practice-home.html',
  styleUrl: './practice-home.scss',
})
export class PracticeHomePage implements OnInit {
  protected readonly syllabus = inject(SyllabusService);
  private readonly practice = inject(PracticeService);

  protected readonly modes: readonly PracticeMode[] = [
    { title: 'Topic practice', description: 'Questions on one topic at a time, with an explanation after each answer.' },
    { title: 'Previous year questions', description: 'Past exam questions with year and source shown. Only verified papers will be published.' },
    { title: 'Mixed practice', description: 'A mix of topics from one or more subjects to test what you remember.' },
  ];

  /** Question counts by subject code. Empty if the count could not be loaded; the rest of the page still works. */
  protected readonly counts = computed(() => new Map((this.practice.overview.data()?.subjects ?? []).map((s) => [s.code, s])));
  protected readonly countsFailed = computed(() => this.practice.overview.status() === 'error');
  /** True when the bank holds only demo (sample) questions, so the page can say they are not exam material. */
  protected readonly demoOnly = computed(() => {
    const bank = this.practice.overview.data()?.questionBank;
    return !!bank && bank.questionsAvailable === 0 && bank.demoQuestionsAvailable > 0;
  });

  ngOnInit(): void { void this.syllabus.loadOverview(); void this.practice.loadOverview(); }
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
}
