import { ChangeDetectionStrategy, Component, output } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { IconComponent } from '../../components/icon/icon.component';
import { PRIMARY_NAV, SECONDARY_NAV } from '../navigation.config';

/** Persistent sidebar for tablet (icon rail) and desktop (full labels). Hidden on mobile. */
@Component({
  selector: 'app-desktop-sidebar',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './desktop-sidebar.component.html',
  styleUrl: './desktop-sidebar.component.scss',
})
export class DesktopSidebarComponent {
  protected readonly primary = PRIMARY_NAV;
  protected readonly groups = SECONDARY_NAV;
  readonly signOut = output<void>();
}
