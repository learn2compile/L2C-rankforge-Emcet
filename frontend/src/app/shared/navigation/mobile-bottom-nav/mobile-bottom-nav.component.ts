import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { IconComponent } from '../../components/icon/icon.component';
import { PRIMARY_NAV } from '../navigation.config';

/**
 * Four primary tabs. `routerLinkActive` matches by URL prefix, so /learn/subjects/math keeps "Learn" active
 * while secondary pages such as /profile activate no tab.
 */
@Component({
  selector: 'app-mobile-bottom-nav',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav aria-label="Primary">
      @for (item of items; track item.path) {
        <a [routerLink]="item.path" routerLinkActive="active" ariaCurrentWhenActive="page">
          <app-icon [name]="item.icon" /><span>{{ item.label }}</span>
        </a>
      }
    </nav>`,
  styleUrl: './mobile-bottom-nav.component.scss',
})
export class MobileBottomNavComponent {
  protected readonly items = PRIMARY_NAV;
}
