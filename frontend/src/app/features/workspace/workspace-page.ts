import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { ExamContextService } from '../../core/services/exam-context.service';
import { NoticeComponent } from '../../shared/components/notice/notice.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';

export type WorkspaceKey = 'revision' | 'analytics' | 'achievements' | 'notifications' | 'profile' | 'subscription' | 'settings' | 'help' | 'feedback';

interface ScreenInfo {
  eyebrow: string; title: string; description: string;
  /** Headline of the "not available yet" notice; screens that show real data (profile, settings, help) leave it out. */
  pending?: { title: string; text: string };
  /** What the finished screen will do, in plain words. */
  upcoming?: string[];
  links: { label: string; route: string }[];
}

const SCREENS: Record<WorkspaceKey, ScreenInfo> = {
  revision: {
    eyebrow: 'Revision', title: 'Revision list', description: 'A place for the questions and concepts you want to revisit.',
    pending: { title: 'Revision is not available yet', text: 'It needs practice questions and saved attempts, which are not connected yet. Nothing has been saved here.' },
    upcoming: ['Questions you answered wrongly, ready to retry', 'Items you bookmarked while practising', 'Reminders for topics that need another pass'],
    links: [{ label: 'Continue your syllabus', route: '/learn/subjects' }],
  },
  analytics: {
    eyebrow: 'Analytics', title: 'Progress & analytics', description: 'See how your preparation is going, without rank guarantees.',
    pending: { title: 'Analytics are not available yet', text: 'There is no practice or test history to analyse, and RankForge will not show invented numbers. Your real syllabus progress is on the Learn pages.' },
    upcoming: ['Practice activity by subject and topic', 'Topics you have revisited and still want to strengthen', 'Study time and session completion over time'],
    links: [{ label: 'Syllabus progress', route: '/learn/subjects' }, { label: 'Study plan', route: '/learn/study-plan' }],
  },
  achievements: {
    eyebrow: 'Achievements', title: 'Achievements', description: 'Milestones that recognise steady, honest preparation.',
    pending: { title: 'Achievements are coming', text: 'Badges will appear once practice and mock tests are connected. Nothing has been earned yet. Your XP and streak are already tracked on the Study plan.' },
    links: [{ label: 'Open your study plan', route: '/learn/study-plan' }],
  },
  notifications: {
    eyebrow: 'Updates', title: 'Notifications', description: 'Reminders and account updates in one place.',
    pending: { title: 'You have no notifications', text: 'Reminders and account updates will appear here once notifications are connected.' },
    links: [],
  },
  subscription: {
    eyebrow: 'Your plan', title: 'Subscription', description: 'Your current plan and what it includes.',
    pending: { title: 'You are on the free plan', text: 'Premium plans are not available yet. When they launch, your plan and billing will be shown here and managed securely by RankForge.' },
    links: [],
  },
  profile: { eyebrow: 'Your account', title: 'Profile', description: 'The account details RankForge holds for you.', links: [{ label: 'Settings', route: '/settings' }] },
  settings: { eyebrow: 'Preferences', title: 'Settings', description: 'Preferences and account controls.', links: [{ label: 'Reset your password', route: '/auth/forgot-password' }] },
  help: {
    eyebrow: 'Help', title: 'Help & support', description: 'Where to start, and what to do if you get stuck.',
    links: [{ label: 'Open your study plan', route: '/learn/study-plan' }, { label: 'Sign in help', route: '/auth/login' }],
  },
  feedback: {
    eyebrow: 'Feedback', title: 'Share feedback', description: 'Tell us what would make RankForge more useful.',
    pending: { title: 'Feedback cannot be sent from here yet', text: 'There is no feedback service connected, so a form here would send your words nowhere. Please share suggestions with the RankForge team directly for now.' },
    links: [],
  },
};

/**
 * Screens whose real feature is not built yet. Each one says so plainly (no sample numbers, no buttons that do nothing)
 * and shows real data where it exists today: the profile shows the signed-in account, settings can change the exam.
 */
@Component({
  selector: 'app-workspace-page',
  standalone: true,
  imports: [RouterLink, NoticeComponent, PageHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './workspace-page.html',
  styleUrl: './workspace-page.scss',
})
export class WorkspacePage {
  private readonly route = inject(ActivatedRoute);
  protected readonly auth = inject(AuthService);
  protected readonly exam = inject(ExamContextService);

  protected readonly screen = toSignal(this.route.data.pipe(map((data) => (data['screen'] ?? 'help') as WorkspaceKey)), { initialValue: (this.route.snapshot.data['screen'] ?? 'help') as WorkspaceKey });
  protected readonly info = computed(() => SCREENS[this.screen()]);

  constructor() { void this.exam.ensureLoaded(); }

  protected changeExam(value: string): void {
    const option = this.exam.options.find((o) => o.code === value);
    if (option) void this.exam.change(option.code);
  }
}
