import { Injectable, signal } from '@angular/core';

export type ToastKind = 'info' | 'success' | 'error';
export interface Toast { id: number; kind: ToastKind; message: string }

const MAX_VISIBLE = 3;
const DURATION: Record<ToastKind, number> = { info: 5000, success: 4000, error: 8000 };

/**
 * Short-lived messages ("Saved", "You are back online"). Use it for confirmation that needs no action.
 * Anything the student must act on (a failed save, a validation problem) belongs inline in the page with <app-notice>.
 * Rendered by <app-toast-host>, which the authenticated layout mounts once.
 */
@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly toasts = signal<Toast[]>([]);
  private nextId = 1;
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();

  info(message: string): void { this.show(message, 'info'); }
  success(message: string): void { this.show(message, 'success'); }
  error(message: string): void { this.show(message, 'error'); }

  show(message: string, kind: ToastKind = 'info'): void {
    if (this.toasts().some((t) => t.message === message && t.kind === kind)) return; // never stack identical messages
    const toast: Toast = { id: this.nextId++, kind, message };
    const next = [...this.toasts(), toast];
    while (next.length > MAX_VISIBLE) this.dismiss(next.shift()!.id);
    this.toasts.set(next);
    if (typeof window !== 'undefined') this.timers.set(toast.id, setTimeout(() => this.dismiss(toast.id), DURATION[kind]));
  }

  dismiss(id: number): void {
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    this.toasts.update((list) => list.filter((t) => t.id !== id));
  }
}
