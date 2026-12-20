import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, PLATFORM_ID, afterNextRender, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { ExamContextService } from '../../../core/services/exam-context.service';
import { AppHeaderComponent } from '../../navigation/app-header/app-header.component';
import { DesktopSidebarComponent } from '../../navigation/desktop-sidebar/desktop-sidebar.component';
import { OfflineBannerComponent } from '../../components/offline-banner/offline-banner.component';
import { ToastHostComponent } from '../../components/toast/toast-host.component';
import { MobileBottomNavComponent } from '../../navigation/mobile-bottom-nav/mobile-bottom-nav.component';
import { MobileMenuDrawerComponent } from '../../navigation/mobile-menu-drawer/mobile-menu-drawer.component';

/**
 * The one application shell for every authenticated screen: header, sidebar (tablet/desktop),
 * bottom navigation + drawer (mobile) and the routed page. Pages render content only.
 */
@Component({
  selector: 'app-authenticated-layout',
  standalone: true,
  imports: [RouterOutlet, OfflineBannerComponent, ToastHostComponent, AppHeaderComponent, DesktopSidebarComponent, MobileBottomNavComponent, MobileMenuDrawerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './authenticated-layout.component.html',
  styleUrl: './authenticated-layout.component.scss',
})
export class AuthenticatedLayoutComponent {
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly examContext = inject(ExamContextService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private opener: HTMLElement | null = null;

  protected readonly drawerOpen = signal(false);
  protected readonly pageTitle = signal('');

  constructor() {
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd), takeUntilDestroyed()).subscribe(() => {
      this.drawerOpen.set(false);
      this.pageTitle.set(this.currentTitle());
    });
    afterNextRender(() => {
      this.pageTitle.set(this.currentTitle());
      void this.examContext.ensureLoaded();
    });
  }

  protected openDrawer(): void {
    this.opener = this.isBrowser ? (document.activeElement as HTMLElement | null) : null;
    this.drawerOpen.set(true);
  }

  protected closeDrawer(): void {
    this.drawerOpen.set(false);
    const opener = this.opener;
    this.opener = null;
    if (opener) setTimeout(() => opener.focus(), 0);
  }

  protected async signOut(): Promise<void> {
    this.drawerOpen.set(false);
    try { await this.auth.signOut(); } catch { /* the local session is cleared either way */ }
    await this.router.navigateByUrl('/');
  }

  private currentTitle(): string {
    let route = this.router.routerState.snapshot.root;
    while (route.firstChild) route = route.firstChild;
    return (route.title ?? '').split(' | ')[0];
  }
}
