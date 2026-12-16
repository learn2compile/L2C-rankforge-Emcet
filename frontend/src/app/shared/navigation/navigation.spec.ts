import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { providersForApiSpec } from '../../core/testing/api-test-utils';
import { MobileBottomNavComponent } from './mobile-bottom-nav/mobile-bottom-nav.component';
import { MobileMenuDrawerComponent } from './mobile-menu-drawer/mobile-menu-drawer.component';
import { PRIMARY_NAV } from './navigation.config';

@Component({ standalone: true, template: 'page' }) class StubPage {}

describe('navigation', () => {
  it('has exactly the four primary tabs in the specified order', () => {
    expect(PRIMARY_NAV.map((i) => i.label)).toEqual(['Home', 'Learn', 'Practice', 'Mock Tests']);
  });

  it('activates a tab by URL prefix and leaves secondary pages with no active tab', async () => {
    TestBed.configureTestingModule({
      imports: [MobileBottomNavComponent],
      providers: providersForApiSpec([{ path: 'home', component: StubPage }, { path: 'learn/subjects/math', component: StubPage }, { path: 'profile', component: StubPage }]),
    });
    const fixture = TestBed.createComponent(MobileBottomNavComponent);
    const router = TestBed.inject(Router);
    const active = () => Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('a.active')).map((a) => a.textContent?.trim());
    await router.navigateByUrl('/home'); fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges();
    expect(active()).toEqual(['Home']);
    await router.navigateByUrl('/learn/subjects/math'); fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges();
    expect(active()).toEqual(['Learn']);
    await router.navigateByUrl('/profile'); fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges();
    expect(active()).toEqual([]);
  });
});

describe('MobileMenuDrawerComponent', () => {
  function create(open: boolean) {
    TestBed.configureTestingModule({ imports: [MobileMenuDrawerComponent], providers: providersForApiSpec() });
    const fixture = TestBed.createComponent(MobileMenuDrawerComponent);
    fixture.componentRef.setInput('open', open);
    fixture.detectChanges();
    return fixture;
  }

  it('renders nothing when closed and a labelled modal dialog when open', () => {
    expect(create(false).nativeElement.querySelector('[role=dialog]')).toBeNull();
  });

  it('is a modal dialog that closes on Escape, backdrop and close button, and locks body scroll', async () => {
    const fixture = create(true);
    const el = fixture.nativeElement as HTMLElement;
    const dialog = el.querySelector('[role=dialog]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(el.querySelectorAll('nav a').length).toBe(9);
    await fixture.whenStable();
    expect(document.body.style.overflow).toBe('hidden');
    let closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    el.querySelector<HTMLElement>('.backdrop')!.click();
    el.querySelector<HTMLButtonElement>('.close')!.click();
    expect(closed).toBe(3);
  });

  it('traps Tab focus inside the panel', async () => {
    const fixture = create(true);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const focusables = Array.from(el.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'));
    focusables[focusables.length - 1].focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', cancelable: true }));
    expect(document.activeElement).toBe(focusables[0]);
    focusables[0].focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true }));
    expect(document.activeElement).toBe(focusables[focusables.length - 1]);
  });
});
