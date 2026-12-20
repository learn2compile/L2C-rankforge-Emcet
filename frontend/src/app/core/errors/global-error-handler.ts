import { HttpErrorResponse } from '@angular/common/http';
import { ErrorHandler, Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { ToastService } from '../../shared/components/toast/toast.service';

const MIN_GAP_MS = 10_000;
const STALE_BUNDLE = /dynamically imported module|Loading chunk|ChunkLoadError/i;

/**
 * Last line of defence for errors nobody caught. The student gets one short message (never a stack trace or an internal
 * error string); the real error goes to the console. API failures are not reported here: each screen shows its own.
 */
@Injectable()
export class GlobalErrorHandler implements ErrorHandler {
  private readonly toast = inject(ToastService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private lastShown = 0;

  handleError(error: unknown): void {
    console.error('[RankForge] Unhandled error', error);
    if (!this.isBrowser || error instanceof HttpErrorResponse) return;
    const now = Date.now();
    if (now - this.lastShown < MIN_GAP_MS) return;
    this.lastShown = now;
    const text = error instanceof Error ? error.message : String(error);
    this.toast.error(STALE_BUNDLE.test(text)
      ? 'A new version of RankForge is available. Please refresh the page.'
      : 'Something unexpected happened. If it keeps happening, refresh the page.');
  }
}
