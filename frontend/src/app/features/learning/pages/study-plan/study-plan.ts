import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ExamCode } from '../../../../core/models/exam.model';
import { ExamContextService } from '../../../../core/services/exam-context.service';
import { ErrorStateComponent, LoadingStateComponent } from '../../../../shared/components/feedback/feedback-states.component';
import { NoticeComponent } from '../../../../shared/components/notice/notice.component';
import { LearnTabsComponent } from '../../components/learn-tabs/learn-tabs.component';
import { PlanMission, PlanStage, RhythmItem } from '../../models/study-plan.model';
import { StudyPlanService } from '../../services/study-plan.service';

interface StudyTip { title: string; description: string }
/** Presentation only: emoji and colour class per subject. All numbers and state come from the API. */
const SUBJECT_VISUAL: Record<string, { icon: string; color: string }> = {
  math: { icon: '📐', color: 'math' },
  physics: { icon: '⚡', color: 'physics' },
  chemistry: { icon: '🧪', color: 'chemistry' },
  revision: { icon: '🔁', color: 'math' },
  bonus: { icon: '🎁', color: 'math' },
};
const STAGE_ICON: Record<string, string> = { foundation: '🌱', core: '📚', practice: '🎯', mock: '🏆', ready: '🚀' };
const VISUAL_FALLBACK = { icon: '📘', color: 'math' };

/**
 * Screen: Study Plan. Renders the student's daily goals, missions, weekly streak and preparation
 * journey from GET /study-plan. XP, levels, streaks and mission completion are decided by the server.
 */
@Component({
  selector: 'app-study-plan',
  standalone: true,
  imports: [CommonModule, FormsModule, LearnTabsComponent, NoticeComponent, LoadingStateComponent, ErrorStateComponent],
  templateUrl: './study-plan.html',
  styleUrl: './study-plan.scss',
})
export class StudyPlanComponent implements OnInit {
  protected readonly service = inject(StudyPlanService);
  protected readonly exam = inject(ExamContextService);
  protected readonly plan = this.service.plan;

  showGoalEditor = false;
  draftMinutes = 180;
  draftQuestions = 60;
  currentTipIndex = 0;

  readonly todayLabel = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  readonly studyTips: StudyTip[] = [
    { title: 'Practice beats passive reading.', description: 'After revising a concept, solve questions without looking at the solution. This helps you identify what you really understand.' },
    { title: 'Give your brain a break.', description: 'Try focused 25–40 minute study sessions followed by short breaks. Consistent focus is more useful than exhausting study marathons.' },
    { title: 'Maintain an error notebook.', description: 'Write down questions you answered incorrectly and revisit them during revision. Your mistakes can become your strongest learning tool.' },
    { title: 'Revise before you forget.', description: 'Revisit important topics after a day, a week and a few weeks. Spaced revision helps strengthen long-term memory.' },
    { title: 'Analyze your practice.', description: 'Do not only count correct answers. Understand why an option is wrong and what concept the question tests.' },
  ];

  // ── derived values (all computed from the latest server plan) ──
  protected readonly completedMissions = computed(() => this.plan()?.missions.filter((m) => m.completed).length ?? 0);
  protected readonly missionProgress = computed(() => this.percent(this.completedMissions(), this.plan()?.missions.length ?? 0));
  protected readonly minuteProgress = computed(() => this.percent(this.plan()?.progress.minutes ?? 0, this.plan()?.goals.dailyMinutes ?? 0));
  protected readonly questionProgress = computed(() => this.percent(this.plan()?.progress.questions ?? 0, this.plan()?.goals.dailyQuestions ?? 0));
  protected readonly remainingMinutes = computed(() => Math.max(0, (this.plan()?.goals.dailyMinutes ?? 0) - (this.plan()?.progress.minutes ?? 0)));
  protected readonly remainingQuestions = computed(() => Math.max(0, (this.plan()?.goals.dailyQuestions ?? 0) - (this.plan()?.progress.questions ?? 0)));
  protected readonly levelProgress = computed(() => this.percent(this.plan()?.xp.xpIntoLevel ?? 0, this.plan()?.xp.xpPerLevel ?? 0));
  protected readonly pathProgress = computed(() => {
    const stages = this.plan()?.stages ?? [];
    return stages.length ? Math.round((stages.filter((s) => s.status === 'completed').length / stages.length) * 100) : 0;
  });
  protected readonly streakMessage = computed(() =>
    this.plan()?.week.some((day) => day.isToday && day.completed)
      ? 'Great work! You have already studied today. Keep your momentum going!'
      : 'Complete at least one study mission today to keep your learning streak alive!');
  protected readonly bonusRemaining = computed(() => Math.max(0, (this.plan()?.bonus.maxPerDay ?? 0) - (this.plan()?.bonus.completedToday ?? 0)));
  protected readonly missionCards = computed(() => (this.plan()?.missions ?? []).map((mission) => ({ ...mission, ...(SUBJECT_VISUAL[mission.subjectCode] ?? VISUAL_FALLBACK) })));
  protected readonly stageCards = computed(() => (this.plan()?.stages ?? []).map((stage) => ({ ...stage, icon: STAGE_ICON[stage.key] ?? '⭐' })));
  protected readonly rhythmCards = computed(() => (this.plan()?.weeklyRhythm ?? []).map((item) => ({ ...item, ...(SUBJECT_VISUAL[item.subjectCode] ?? VISUAL_FALLBACK) })));

  get currentTip(): StudyTip { return this.studyTips[this.currentTipIndex]; }

  ngOnInit(): void {
    void this.service.load();
    void this.exam.ensureLoaded();
  }

  protected reload(): void { void this.service.load(); }
  protected trackById(_index: number, item: { id: number }): number { return item.id; }
  protected trackByKey(_index: number, item: PlanStage | { key: string }): string { return item.key; }
  protected trackByDay(_index: number, item: RhythmItem): string { return item.day; }
  protected trackByDay2(_index: number, item: { iso: string }): string { return item.iso; }

  protected missionActionLabel(mission: PlanMission): string {
    return mission.status === 'completed' ? '✓ Completed' : mission.status === 'started' ? '✓ Mark complete' : 'Start mission →';
  }
  protected onMissionAction(mission: PlanMission): void {
    if (mission.status === 'pending') void this.service.startMission(mission.id);
    else if (mission.status === 'started') void this.service.completeMission(mission.id);
  }
  protected claimBonus(): void { void this.service.claimBonusSession(); }

  protected changeExam(code: ExamCode): void { void this.exam.change(code); }

  protected toggleGoalEditor(): void {
    this.showGoalEditor = !this.showGoalEditor;
    const goals = this.plan()?.goals;
    if (this.showGoalEditor && goals) { this.draftMinutes = goals.dailyMinutes; this.draftQuestions = goals.dailyQuestions; }
  }
  protected async saveGoals(): Promise<void> {
    const ok = await this.service.saveGoals(Number(this.draftMinutes), Number(this.draftQuestions));
    if (ok) this.showGoalEditor = false;
  }

  protected nextTip(): void { this.currentTipIndex = (this.currentTipIndex + 1) % this.studyTips.length; }

  private percent(value: number, total: number): number {
    return total <= 0 ? 0 : Math.min(100, Math.max(0, (value / total) * 100));
  }
}
