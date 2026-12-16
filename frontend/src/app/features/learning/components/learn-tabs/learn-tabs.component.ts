import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

/** Sub-navigation shared by every screen under the Learn tab. */
@Component({
  selector: 'app-learn-tabs',
  standalone: true,
  imports: [RouterLink, RouterLinkActive],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav aria-label="Learn sections">
      <a routerLink="/learn" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }" ariaCurrentWhenActive="page">Overview</a>
      <a routerLink="/learn/study-plan" routerLinkActive="active" ariaCurrentWhenActive="page">Study plan</a>
      <a routerLink="/learn/subjects" routerLinkActive="active" ariaCurrentWhenActive="page">Subjects</a>
    </nav>`,
  styles: `
    nav { display: inline-flex; gap: 4px; padding: 4px; border: 1px solid var(--color-border, #e8e9e2); border-radius: 999px; background: #fff; }
    a { min-height: 40px; display: inline-flex; align-items: center; padding: 0 18px; border-radius: 999px; color: #74786e; font-size: 13px; font-weight: 700; text-decoration: none; -webkit-tap-highlight-color: transparent;
        &.active { background: #fff0e8; color: #e95418; } &:focus-visible { outline: 3px solid #ffb18b; outline-offset: 1px; } }
  `,
})
export class LearnTabsComponent {}
