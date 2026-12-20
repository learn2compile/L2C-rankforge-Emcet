import { ChangeDetectionStrategy, Component, OnInit, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EmptyStateComponent, ErrorStateComponent, LoadingStateComponent } from '../../../../shared/components/feedback/feedback-states.component';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { PageHeaderComponent } from '../../../../shared/components/page-header/page-header.component';
import { ProgressBarComponent } from '../../../../shared/components/progress/progress-bar.component';
import { SubjectBadgeComponent } from '../../../../shared/components/subject-badge/subject-badge.component';
import { subjectTheme } from '../../../../shared/utils/subject-theme';
import { LearnTabsComponent } from '../../components/learn-tabs/learn-tabs.component';
import { SubjectSummary } from '../../models/syllabus.model';
import { StudyPlanService } from '../../services/study-plan.service';
import { SyllabusService } from '../../services/syllabus.service';

/**
 * Screen: Learning Home. A summary of the Learn area built only from real data: where to continue in the
 * syllabus, how today's study plan is going, and progress per subject. Each section loads and fails on its own.
 */
@Component({
  selector: 'app-learn-home-page',
  standalone: true,
  imports: [RouterLink, IconComponent, PageHeaderComponent, SubjectBadgeComponent, ProgressBarComponent, LearnTabsComponent, LoadingStateComponent, ErrorStateComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './learn-home.html',
  styleUrl: './learn-home.scss',
})
export class LearnHomePage implements OnInit {
  protected readonly syllabus = inject(SyllabusService);
  protected readonly studyPlan = inject(StudyPlanService);

  /** Subject to resume: one with topics in progress, else the subject of the first unfinished mission today, else the first with topics left. */
  protected readonly resume = computed<{ subject: SubjectSummary; started: boolean } | null>(() => {
    const subjects = this.syllabus.overview()?.subjects.filter((s) => s.nextTopic) ?? [];
    if (!subjects.length) return null;
    const inProgress = subjects.find((s) => s.topicsInProgress > 0);
    if (inProgress) return { subject: inProgress, started: true };
    const openMission = this.studyPlan.plan()?.missions.find((m) => m.kind === 'daily' && !m.completed);
    const fromMission = openMission ? subjects.find((s) => s.code === openMission.subjectCode) : undefined;
    const subject = fromMission ?? subjects[0];
    return { subject, started: subject.topicsCompleted > 0 };
  });

  protected readonly today = computed(() => {
    const plan = this.studyPlan.plan();
    if (!plan) return null;
    const daily = plan.missions.filter((m) => m.kind === 'daily');
    return {
      plan,
      done: daily.filter((m) => m.completed).length,
      total: daily.length,
      minutesPercent: this.percent(plan.progress.minutes, plan.goals.dailyMinutes),
      questionsPercent: this.percent(plan.progress.questions, plan.goals.dailyQuestions),
    };
  });

  ngOnInit(): void { this.loadSyllabus(); this.loadPlan(); }
  protected loadSyllabus(): void { void this.syllabus.loadOverview(); }
  protected loadPlan(): void { void this.studyPlan.load(); }
  protected theme(code: string) { return subjectTheme(code); }
  private percent(value: number, goal: number): number { return goal > 0 ? Math.min(100, Math.round((value / goal) * 100)) : 0; }
}
