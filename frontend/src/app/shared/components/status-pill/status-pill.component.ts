import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type PillVariant = 'neutral' | 'success' | 'warning';

/** Small label for a status ("Planned", "In progress", "Completed"). It states a fact; it is not a button. */
@Component({
  selector: 'app-status-pill',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="pill" [class]="variant()"><ng-content /></span>`,
  styles: `
    :host { display: inline-block; flex: none; }
    .pill { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 11px; font-weight: 800; letter-spacing: .04em; }
    .neutral { background: #eeeee8; color: #62665c; }
    .success { background: #dff5ea; color: #16794f; }
    .warning { background: #fdf0d9; color: #8a5a06; }
  `,
})
export class StatusPillComponent {
  readonly variant = input<PillVariant>('neutral');
}
