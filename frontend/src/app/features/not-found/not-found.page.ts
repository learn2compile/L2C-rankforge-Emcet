import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Shown for any URL that matches no route. Public (no shell), so it works signed in or out. */
@Component({
  selector: 'app-not-found-page',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page" id="main-content">
      <p class="code" aria-hidden="true">404</p>
      <h1>This page does not exist</h1>
      <p>The link may be old or mistyped. Your progress is safe.</p>
      <p class="links"><a class="primary" routerLink="/home">Go to your dashboard</a><a routerLink="/">RankForge home</a></p>
    </main>`,
  styles: `
    .page { min-height: 100vh; display: grid; align-content: center; justify-items: center; gap: 10px; padding: 24px; background: var(--color-page, #f8f8f5); color: #22241f; text-align: center; }
    .code { margin: 0; color: var(--color-primary, #ff5c1a); font-size: 56px; font-weight: 800; }
    h1 { margin: 0; font-size: 24px; } p { margin: 0; color: #62665c; }
    .links { display: flex; flex-wrap: wrap; gap: 10px 18px; justify-content: center; margin-top: 12px; }
    a { display: inline-flex; align-items: center; min-height: 48px; padding: 0 14px; color: #e95418; font-weight: 800; text-decoration: none; }
    a.primary { padding: 0 20px; border-radius: 12px; background: var(--color-primary, #ff5c1a); color: #fff; }
    a:focus-visible { outline: 3px solid #22241f; outline-offset: 2px; }
  `,
})
export class NotFoundPage {}
