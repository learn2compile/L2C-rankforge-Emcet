import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { IconComponent } from '../icon/icon.component';
import { ToastService } from './toast.service';

/** Renders ToastService messages above the bottom navigation (mobile) or in the corner (desktop). Mount once, in the shell. */
@Component({
  selector: 'app-toast-host',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="host" aria-live="polite">
      @for (toast of toasts.toasts(); track toast.id) {
        <div class="toast" [class]="toast.kind" [attr.role]="toast.kind === 'error' ? 'alert' : 'status'">
          <span class="message">{{ toast.message }}</span>
          <button type="button" aria-label="Dismiss message" (click)="toasts.dismiss(toast.id)"><app-icon name="close" /></button>
        </div>
      }
    </div>`,
  styles: `
    .host { position: fixed; z-index: 60; left: 12px; right: 12px; bottom: calc(84px + env(safe-area-inset-bottom, 0px)); display: grid; gap: 8px; pointer-events: none; }
    .toast { display: flex; align-items: center; justify-content: space-between; gap: 8px; max-width: 420px; padding: 10px 6px 10px 16px; border-radius: 12px; background: #22241f; color: #fff; font-size: 14px; line-height: 1.5; box-shadow: 0 8px 24px rgba(0, 0, 0, .18); pointer-events: auto; }
    .success { background: #16794f; } .error { background: #b42323; }
    .message { min-width: 0; overflow-wrap: anywhere; }
    button { display: grid; place-items: center; flex: none; width: 44px; height: 44px; border: 0; border-radius: 10px; background: transparent; color: inherit; cursor: pointer; }
    button:focus-visible { outline: 3px solid #fff; outline-offset: -3px; }
    @media (min-width: 768px) { .host { left: auto; right: 20px; bottom: 20px; width: 420px; } }
  `,
})
export class ToastHostComponent {
  protected readonly toasts = inject(ToastService);
}
