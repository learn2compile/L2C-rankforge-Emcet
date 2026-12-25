import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { renderMath } from './math-text.logic';

/**
 * Shows question text with LaTeX formulas. The HTML comes only from renderMath (escaped text + KaTeX with trust off), which is why it
 * is marked trusted here: Angular's own sanitiser would strip the inline styles KaTeX needs to lay out a formula.
 */
@Component({
  selector: 'app-math',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="math-text" [innerHTML]="html()"></span>`,
  styles: `:host { display: inline; overflow-wrap: anywhere; } .math-text { white-space: pre-wrap; } :host ::ng-deep .katex-display { margin: .6em 0; overflow-x: auto; overflow-y: hidden; max-width: 100%; }`,
})
export class MathTextComponent {
  private readonly sanitizer = inject(DomSanitizer);
  readonly text = input<string | null | undefined>('');
  protected readonly html = computed(() => this.sanitizer.bypassSecurityTrustHtml(renderMath(this.text())));
}
