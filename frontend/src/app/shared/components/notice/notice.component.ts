import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { IconComponent, IconName } from '../icon/icon.component';

export type NoticeVariant = 'info' | 'pending' | 'success' | 'error';
const ICONS: Record<NoticeVariant, IconName> = { info: 'info', pending: 'clock', success: 'check', error: 'alert' };

/**
 * Inline message inside a page: something is not available yet (pending), a step failed (error), it worked (success),
 * or plain information. Errors are announced immediately (role="alert"); the rest politely (role="status").
 * For a whole-screen load failure use <app-error-state> (it has a retry button); for a short-lived message use ToastService.
 */
@Component({
  selector: 'app-notice',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="notice" [class]="variant()" [attr.role]="variant() === 'error' ? 'alert' : 'status'">
      <app-icon [name]="iconName()" />
      <div class="body">
        @if (title()) { <h2>{{ title() }}</h2> }
        <div class="text"><ng-content /></div>
      </div>
    </div>`,
  styles: `
    :host { display: block; }
    .notice { display: flex; gap: 12px; align-items: flex-start; padding: 16px 18px; border: 1px solid; border-radius: 16px; font-size: 14px; line-height: 1.7; }
    app-icon { margin-top: 2px; }
    .body { min-width: 0; color: #22241f; }
    h2 { margin: 0 0 4px; font-size: 16px; }
    .text { color: #62665c; overflow-wrap: anywhere; }
    .info { background: #f1f6fd; border-color: #cddff5; color: #2a6aa8; }
    .pending { background: #fff7f1; border-color: #e0b89f; border-style: dashed; color: #e95418; }
    .success { background: #e9f8f1; border-color: #bfe8d4; color: #16794f; }
    .error { background: #fff6f6; border-color: #f3c9c9; color: #d94b4b; }
    .error .text { color: #8f2f2f; }
  `,
})
export class NoticeComponent {
  readonly variant = input<NoticeVariant>('info');
  readonly title = input('');
  protected readonly iconName = computed(() => ICONS[this.variant()]);
}
