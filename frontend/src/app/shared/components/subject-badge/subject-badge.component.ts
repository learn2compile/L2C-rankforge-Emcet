import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { subjectTheme } from '../../utils/subject-theme';

/** Square badge with the subject's letter and colour. Decorative: always put the subject name next to it. */
@Component({
  selector: 'app-subject-badge',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': 'theme().cssClass', '[class.small]': "size() === 'sm'", 'aria-hidden': 'true' },
  template: `{{ theme().letter }}`,
  styles: `
    :host { display: grid; place-items: center; flex: none; width: 48px; height: 48px; border-radius: 14px; background: var(--subject-bg, #fff0e8); color: var(--subject-ink, #e95418); font: 800 20px var(--font-heading, sans-serif); }
    :host(.small) { width: 40px; height: 40px; border-radius: 12px; font-size: 16px; }
  `,
})
export class SubjectBadgeComponent {
  readonly code = input.required<string>();
  readonly size = input<'md' | 'sm'>('md');
  protected readonly theme = computed(() => subjectTheme(this.code()));
}
