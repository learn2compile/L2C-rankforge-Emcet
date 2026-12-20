import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { NoticeComponent } from '../../shared/components/notice/notice.component';

type SubjectTone = 'math' | 'physics' | 'chemistry';
type MissionStatus = 'available' | 'completed';

interface Mission {
  id: number;
  title: string;
  description: string;
  subject: string;
  duration: string;
  xp: number;
  icon: string;
  status: MissionStatus;
  route: string;
}

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [RouterLink, NoticeComponent],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss'
})
export class Dashboard {
  private readonly router = inject(Router);
  readonly auth = inject(AuthService);

  readonly today = new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    month: 'long',
    day: 'numeric'
  }).format(new Date());

  // DEMO DATA: replace with GET /api/v1/dashboard when the dashboard API is ready.
  readonly isPreview = true;
  readonly examName = signal<'AP EAPCET' | 'TS EAPCET'>('AP EAPCET');
  readonly targetYear = 2027;
  readonly examDateAvailable = false;
  readonly daysRemaining: number | null = null;

  readonly xp = signal(680);
  readonly xpPerLevel = 1000;
  readonly level = computed(() => Math.floor(this.xp() / this.xpPerLevel) + 1);
  readonly xpInCurrentLevel = computed(() => this.xp() % this.xpPerLevel);
  readonly levelProgress = computed(() => (this.xpInCurrentLevel() / this.xpPerLevel) * 100);
  readonly streak = signal(5);
  readonly totalQuestions = 128;
  readonly focusMinutes = 390;
  readonly topicsCompleted = 14;

  readonly missions = signal<Mission[]>([
    {
      id: 1,
      title: 'Revise quadratic equations',
      description: 'Refresh key formulas and solve a few examples.',
      subject: 'Mathematics',
      duration: '20 min',
      xp: 10,
      icon: '∑',
      status: 'available',
      route: '/practice'
    },
    {
      id: 2,
      title: 'Solve 15 Physics questions',
      description: 'Build confidence in laws of motion.',
      subject: 'Physics',
      duration: '15 min',
      xp: 15,
      icon: 'ϟ',
      status: 'available',
      route: '/practice'
    },
    {
      id: 3,
      title: 'Revise atomic structure',
      description: 'Review your notes and important concepts.',
      subject: 'Chemistry',
      duration: '15 min',
      xp: 10,
      icon: '⚗',
      status: 'available',
      route: '/revision'
    }
  ]);

  readonly completedMissions = computed(
    () => this.missions().filter(mission => mission.status === 'completed').length
  );
  readonly missionProgress = computed(
    () => (this.completedMissions() / this.missions().length) * 100
  );
  readonly missionXp = computed(
    () => this.missions().reduce((total, mission) => total + mission.xp, 0)
  );

  readonly subjects: {
    name: string;
    short: string;
    tone: SubjectTone;
    progress: number;
    topicsDone: number;
    topicsTotal: number;
    accuracy: number;
    next: string;
    route: string;
  }[] = [
    {
      name: 'Mathematics',
      short: 'M',
      tone: 'math',
      progress: 42,
      topicsDone: 12,
      topicsTotal: 28,
      accuracy: 76,
      next: 'Quadratic equations',
      route: '/learn/subjects'
    },
    {
      name: 'Physics',
      short: 'P',
      tone: 'physics',
      progress: 28,
      topicsDone: 8,
      topicsTotal: 29,
      accuracy: 64,
      next: 'Laws of motion',
      route: '/learn/subjects'
    },
    {
      name: 'Chemistry',
      short: 'C',
      tone: 'chemistry',
      progress: 35,
      topicsDone: 10,
      topicsTotal: 28,
      accuracy: 71,
      next: 'Atomic structure',
      route: '/learn/subjects'
    }
  ];

  readonly rewardMessage = signal('');
  readonly showReward = signal(false);

  private rewardTimer?: ReturnType<typeof setTimeout>;

  get firstName(): string {
    return this.auth.user()?.name?.split(' ')[0] || 'Student';
  }

  get greeting(): string {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  }

  completeMission(id: number): void {
    const mission = this.missions().find(item => item.id === id);
    if (!mission || mission.status === 'completed') return;

    this.missions.update(items =>
      items.map(item =>
        item.id === id ? { ...item, status: 'completed' as const } : item
      )
    );

    this.xp.update(current => current + mission.xp);
    this.rewardMessage.set(`Mission complete! +${mission.xp} XP`);
    this.showReward.set(true);

    if (this.rewardTimer) clearTimeout(this.rewardTimer);
    this.rewardTimer = setTimeout(() => this.showReward.set(false), 2600);
  }

  openMission(mission: Mission): void {
    void this.router.navigateByUrl(mission.route);
  }

  selectExam(value: string): void {
    if (value === 'AP EAPCET' || value === 'TS EAPCET') {
      this.examName.set(value);
    }
  }

}