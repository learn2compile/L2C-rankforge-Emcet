import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, PLATFORM_ID, effect, inject, input, output, viewChild } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { IconComponent } from '../../components/icon/icon.component';
import { SECONDARY_NAV } from '../navigation.config';

/**
 * Slide-in menu for secondary destinations on mobile.
 * Accessibility: role=dialog + aria-modal, focus moves in on open, Tab is trapped, Escape and the backdrop
 * close it, body scroll is locked while open. The layout restores focus to the opener and marks the page inert.
 */
@Component({
  selector: 'app-mobile-menu-drawer',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './mobile-menu-drawer.component.html',
  styleUrl: './mobile-menu-drawer.component.scss',
})
export class MobileMenuDrawerComponent {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private readonly closeButton = viewChild<ElementRef<HTMLButtonElement>>('closeButton');

  protected readonly groups = SECONDARY_NAV;
  readonly open = input.required<boolean>();
  readonly closed = output<void>();
  readonly signOut = output<void>();

  constructor() {
    effect(() => {
      if (!this.isBrowser) return;
      const isOpen = this.open();
      document.body.style.overflow = isOpen ? 'hidden' : '';
      if (isOpen) setTimeout(() => this.closeButton()?.nativeElement.focus(), 0);
    });
    inject(DestroyRef).onDestroy(() => { if (this.isBrowser) document.body.style.overflow = ''; });
  }

  @HostListener('document:keydown', ['$event'])
  protected onKeydown(event: KeyboardEvent): void {
    if (!this.open()) return;
    if (event.key === 'Escape') { event.preventDefault(); this.closed.emit(); return; }
    if (event.key !== 'Tab') return;
    const focusable = Array.from(this.panel()?.nativeElement.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ?? []);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && active === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && active === last) { event.preventDefault(); first.focus(); }
  }
}
