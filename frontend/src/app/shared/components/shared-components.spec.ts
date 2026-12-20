import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NetworkStatusService } from '../../core/services/network-status.service';
import { NoticeComponent } from './notice/notice.component';
import { OfflineBannerComponent } from './offline-banner/offline-banner.component';
import { PageHeaderComponent } from './page-header/page-header.component';
import { StatusPillComponent } from './status-pill/status-pill.component';
import { SubjectBadgeComponent } from './subject-badge/subject-badge.component';
import { ToastHostComponent } from './toast/toast-host.component';
import { ToastService } from './toast/toast.service';

@Component({
  standalone: true,
  imports: [NoticeComponent, StatusPillComponent, SubjectBadgeComponent, PageHeaderComponent],
  template: `
    <app-page-header eyebrow="Learn" title="Subjects" description="Pick one."><button type="button">Action</button></app-page-header>
    <app-notice [variant]="variant()" title="Heads up">Body text</app-notice>
    <app-status-pill variant="success">Completed</app-status-pill>
    <app-subject-badge code="physics" size="sm" />`,
})
class Host { readonly variant = signal<'info' | 'pending' | 'success' | 'error'>('error'); }

describe('shared components', () => {
  it('page header renders one h1, the label, the help text and projected actions', () => {
    const f = TestBed.createComponent(Host); f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelectorAll('h1').length).toBe(1);
    expect(el.querySelector('h1')?.textContent).toBe('Subjects');
    expect(el.querySelector('.eyebrow')?.textContent).toBe('Learn');
    expect(el.querySelector('.lede')?.textContent).toBe('Pick one.');
    expect(el.querySelector('.extra button')).not.toBeNull();
  });

  it('notice announces errors as alerts and everything else as status', () => {
    const f = TestBed.createComponent(Host); f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('.notice')?.getAttribute('role')).toBe('alert');
    expect(el.querySelector('.notice')?.className).toContain('error');
    f.componentInstance.variant.set('pending'); f.detectChanges();
    expect(el.querySelector('.notice')?.getAttribute('role')).toBe('status');
    expect(el.querySelector('.notice h2')?.textContent).toBe('Heads up');
    expect(el.querySelector('.notice .text')?.textContent).toContain('Body text');
  });

  it('pill and subject badge show their text and the subject colour class', () => {
    const f = TestBed.createComponent(Host); f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('.pill')?.className).toContain('success');
    const badge = el.querySelector('app-subject-badge')!;
    expect(badge.textContent?.trim()).toBe('P');
    expect(badge.className).toContain('subject-physics');
    expect(badge.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('ToastService and host', () => {
  beforeEach(() => { vi.useFakeTimers(); TestBed.configureTestingModule({ imports: [ToastHostComponent] }); });
  afterEach(() => vi.useRealTimers());

  it('shows a message, dismisses it by button, and by timeout', () => {
    const toast = TestBed.inject(ToastService);
    const f = TestBed.createComponent(ToastHostComponent);
    toast.success('Saved'); f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('.toast')?.textContent).toContain('Saved');
    el.querySelector<HTMLButtonElement>('.toast button')!.click(); f.detectChanges();
    expect(el.querySelector('.toast')).toBeNull();
    toast.info('Later'); vi.advanceTimersByTime(5001); f.detectChanges();
    expect(el.querySelector('.toast')).toBeNull();
  });

  it('errors are alerts, identical messages do not stack, and only three are visible', () => {
    const toast = TestBed.inject(ToastService);
    const f = TestBed.createComponent(ToastHostComponent);
    toast.error('Failed'); toast.error('Failed'); f.detectChanges();
    expect(f.nativeElement.querySelectorAll('.toast').length).toBe(1);
    expect(f.nativeElement.querySelector('.toast')?.getAttribute('role')).toBe('alert');
    toast.info('1'); toast.info('2'); toast.info('3'); f.detectChanges();
    expect(toast.toasts().map((t) => t.message)).toEqual(['1', '2', '3']);
  });
});

describe('OfflineBannerComponent', () => {
  it('appears only while offline', () => {
    TestBed.configureTestingModule({ imports: [OfflineBannerComponent] });
    const f = TestBed.createComponent(OfflineBannerComponent);
    const network = TestBed.inject(NetworkStatusService);
    network.online.set(true); f.detectChanges();
    expect((f.nativeElement as HTMLElement).querySelector('.bar')).toBeNull();
    network.online.set(false); f.detectChanges();
    expect((f.nativeElement as HTMLElement).querySelector('.bar')?.textContent).toContain('offline');
  });
});
