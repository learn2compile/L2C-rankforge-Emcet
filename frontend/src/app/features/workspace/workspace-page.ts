import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

 type WorkspaceKey = 'practice' | 'mock-tests' | 'revision' | 'analytics' | 'achievements' | 'notifications' | 'profile' | 'subscription' | 'settings' | 'help' | 'feedback';

@Component({ selector: 'app-workspace-page', standalone: true, imports: [RouterLink], templateUrl: './workspace-page.html', styleUrl: './workspace-page.scss' })
export class WorkspacePage {
  private readonly route = inject(ActivatedRoute);
  readonly screen = signal<WorkspaceKey>((this.route.snapshot.data['screen'] || 'practice') as WorkspaceKey);
  readonly notice = signal('');
  readonly pageInfo: Record<WorkspaceKey, { eyebrow: string; title: string; description: string; icon: string }> = {
    practice: { eyebrow: 'BUILD UNDERSTANDING', title: 'Practice questions', description: 'Choose a subject and start a focused practice session.', icon: '◎' },
    'mock-tests': { eyebrow: 'PRACTICE YOUR PACE', title: 'Mock tests', description: 'Use timed practice to build familiarity with an exam-style session.', icon: '◷' },
    revision: { eyebrow: 'LEARN FROM YOUR ATTEMPTS', title: 'Revision list', description: 'A dedicated place for questions and concepts you want to revisit.', icon: '↻' },
    analytics: { eyebrow: 'YOUR LEARNING SIGNALS', title: 'Progress & analytics', description: 'Review practice activity and topic completion without rank guarantees.', icon: '↗' },
    achievements: { eyebrow: 'KEEP GOING', title: 'Achievements', description: 'Milestones that recognise steady, honest preparation.', icon: '★' },
    subscription: { eyebrow: 'YOUR PLAN', title: 'Subscription', description: 'See your current plan and what is included.', icon: '◈' },
    notifications: { eyebrow: 'UPDATES', title: 'Notifications', description: 'Keep useful reminders and account updates together.', icon: '♧' },
    profile: { eyebrow: 'YOUR ACCOUNT', title: 'Profile', description: 'Review the account details associated with this preview session.', icon: '◉' },
    settings: { eyebrow: 'MAKE IT YOURS', title: 'Settings', description: 'Preferences and account controls for your preparation workspace.', icon: '⚙' },
    help: { eyebrow: 'HERE TO HELP', title: 'Help & support', description: 'Find guidance for using RankForge and getting unstuck.', icon: '?' },
    feedback: { eyebrow: 'HELP US IMPROVE', title: 'Share feedback', description: 'Tell us what would make your preparation workflow more useful.', icon: '✳' },
  };
  constructor() { this.route.data.subscribe((data) => { this.screen.set((data['screen'] || 'practice') as WorkspaceKey); this.notice.set(''); }); }
  get info() { return this.pageInfo[this.screen()]; }
  action(message: string): void { this.notice.set(message); }
}
