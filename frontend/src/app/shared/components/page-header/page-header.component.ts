import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** The heading block every screen starts with: small label, the page's one <h1>, an optional line of help. Project actions or tabs into it. */
@Component({
  selector: 'app-page-header',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="head">
      <div class="text">
        @if (eyebrow()) { <p class="eyebrow">{{ eyebrow() }}</p> }
        <h1>{{ title() }}</h1>
        @if (description()) { <p class="lede">{{ description() }}</p> }
      </div>
      <div class="extra"><ng-content /></div>
    </header>`,
  styles: `
    :host { display: block; }
    .head { display: flex; flex-direction: column; gap: 16px; }
    .eyebrow { margin: 0 0 6px; color: #e95418; font-size: 11px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; }
    h1 { margin: 0; font-size: clamp(24px, 6vw, 32px); overflow-wrap: anywhere; }
    .lede { max-width: 560px; margin: 8px 0 0; color: #74786e; font-size: 14px; line-height: 1.7; }
    .extra:empty { display: none; }
    @media (min-width: 640px) { .head { flex-direction: row; justify-content: space-between; align-items: flex-end; } }
  `,
})
export class PageHeaderComponent {
  readonly title = input.required<string>();
  readonly eyebrow = input('');
  readonly description = input('');
}
