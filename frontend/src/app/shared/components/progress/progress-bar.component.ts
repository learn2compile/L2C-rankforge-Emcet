import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Accessible progress bar. Colour comes from the surrounding `--subject` custom property (or the brand colour). */
@Component({
  selector: 'app-progress-bar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="track" role="progressbar" [attr.aria-valuenow]="clamped()" aria-valuemin="0" aria-valuemax="100" [attr.aria-label]="label()"><i [style.width.%]="clamped()"></i></div>`,
  styles: `
    :host { display: block; }
    .track { height: var(--bar-height, 8px); overflow: hidden; border-radius: 999px; background: var(--bar-track, #eeeee8); }
    i { display: block; height: 100%; border-radius: inherit; background: var(--subject, var(--color-primary, #ff5c1a)); transition: width .5s ease; }
    @media (prefers-reduced-motion: reduce) { i { transition: none; } }
  `,
})
export class ProgressBarComponent {
  readonly value = input.required<number>();
  readonly label = input('Progress');
  protected readonly clamped = computed(() => Math.min(100, Math.max(0, Math.round(this.value()))));
}
