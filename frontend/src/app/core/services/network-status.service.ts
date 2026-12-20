import { isPlatformBrowser } from '@angular/common';
import { DestroyRef, Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { ToastService } from '../../shared/components/toast/toast.service';

/** Whether the browser reports a network connection. (It can only say "no network"; a reachable network can still have a down server.) */
@Injectable({ providedIn: 'root' })
export class NetworkStatusService {
  readonly online = signal(true);

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
    const toast = inject(ToastService);
    this.online.set(navigator.onLine);
    const goOnline = () => { this.online.set(true); toast.success('You are back online.'); };
    const goOffline = () => this.online.set(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    inject(DestroyRef).onDestroy(() => { window.removeEventListener('online', goOnline); window.removeEventListener('offline', goOffline); });
  }
}
