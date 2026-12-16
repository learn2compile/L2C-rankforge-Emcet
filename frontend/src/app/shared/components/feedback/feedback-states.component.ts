import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/** Skeleton placeholder shown while a screen's data loads. */
@Component({
  selector: 'app-loading-state',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="grid" role="status" aria-live="polite" aria-busy="true"><span class="sr-only">{{ label() }}</span>@for (n of items(); track n) {<div class="skeleton"></div>}</div>`,
  styles: `
    .grid { display: grid; gap: 14px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr)); }
    .skeleton { height: 150px; border-radius: 16px; background: linear-gradient(100deg, #eeeee8 30%, #f7f7f3 50%, #eeeee8 70%); background-size: 200% 100%; animation: shimmer 1.3s linear infinite; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; }
    @keyframes shimmer { to { background-position: -200% 0; } }
    @media (prefers-reduced-motion: reduce) { .skeleton { animation: none; } }
  `,
})
export class LoadingStateComponent {
  readonly label = input('Loading');
  readonly count = input(3);
  protected items(): number[] { return Array.from({ length: this.count() }, (_, i) => i); }
}

/** Error panel with an optional retry action. */
@Component({
  selector: 'app-error-state',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="panel" role="alert"><strong>{{ title() }}</strong><p>{{ message() }}</p>@if (retryable()) {<button type="button" (click)="retry.emit()">Try again</button>}</div>`,
  styles: `
    .panel { padding: 22px; border: 1px solid #f3c9c9; border-radius: 16px; background: #fff6f6; color: #8f2f2f; }
    strong { display: block; font-size: 14px; } p { margin: 6px 0 14px; font-size: 12px; line-height: 1.6; }
    button { min-height: 44px; padding: 0 18px; border: 0; border-radius: 10px; background: #d94b4b; color: #fff; font: inherit; font-size: 12px; font-weight: 700; cursor: pointer; }
    button:focus-visible { outline: 3px solid #f3a3a3; outline-offset: 2px; }
  `,
})
export class ErrorStateComponent {
  readonly title = input('Something went wrong');
  readonly message = input.required<string>();
  readonly retryable = input(true);
  readonly retry = output<void>();
}

/** Empty state. Project an action (link or button) into the component if one is useful. */
@Component({
  selector: 'app-empty-state',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="panel"><strong>{{ title() }}</strong><p>{{ message() }}</p><ng-content /></div>`,
  styles: `
    .panel { padding: 36px 22px; border: 1px dashed #dcdcd2; border-radius: 16px; background: #fff; text-align: center; color: #62665c; }
    strong { display: block; color: #22241f; font-size: 15px; } p { max-width: 420px; margin: 8px auto 16px; font-size: 12px; line-height: 1.7; }
  `,
})
export class EmptyStateComponent {
  readonly title = input.required<string>();
  readonly message = input.required<string>();
}
