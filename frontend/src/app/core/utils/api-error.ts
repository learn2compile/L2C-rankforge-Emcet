import { HttpErrorResponse } from '@angular/common/http';

/** Converts any thrown value into a message that is safe to show to a student. */
export function apiErrorMessage(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    const apiMessage = error.error?.error?.message;
    if (typeof apiMessage === 'string') return apiMessage;
    if (error.status === 0) return 'Could not connect to the RankForge API. Check your connection and try again.';
    if (error.status >= 500) return 'RankForge could not complete that request. Please try again shortly.';
  }
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}
