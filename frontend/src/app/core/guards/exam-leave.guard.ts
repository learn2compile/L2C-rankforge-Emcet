import { CanDeactivateFn } from '@angular/router';

/** A screen that must ask before the student walks away (the exam room). */
export interface ConfirmsLeaving { canLeave(): boolean }
export const examLeaveGuard: CanDeactivateFn<ConfirmsLeaving> = (page) => page.canLeave();
