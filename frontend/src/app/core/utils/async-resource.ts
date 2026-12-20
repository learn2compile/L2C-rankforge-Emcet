import { computed, signal } from '@angular/core';
import { apiErrorMessage } from './api-error';

export type ResourceStatus = 'idle' | 'loading' | 'error' | 'ready';

/**
 * Loads one thing for a screen and exposes it as signals: `data`, `loading`, `error`, `status`.
 * Replaces the hand-written "loading / error / try / catch / finally" block each page used to repeat.
 *
 * - `load(...args)` starts a load and clears the previous data and error.
 * - `reload()` repeats the last load (wire it to the retry button of <app-error-state>).
 * - A response from an older load is ignored, so quickly moving between pages can never show the wrong one.
 */
export class AsyncResource<T, A extends unknown[] = []> {
  readonly data = signal<T | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly status = computed<ResourceStatus>(() => {
    if (this.error()) return 'error';
    if (this.loading()) return 'loading';
    return this.data() !== null ? 'ready' : 'idle';
  });

  private run = 0;
  private lastArgs: A | null = null;

  constructor(private readonly loader: (...args: A) => Promise<T>, private readonly toMessage: (error: unknown) => string = apiErrorMessage) {}

  async load(...args: A): Promise<void> {
    const ticket = ++this.run;
    this.lastArgs = args;
    this.data.set(null);
    this.error.set('');
    this.loading.set(true);
    try {
      const result = await this.loader(...args);
      if (ticket === this.run) this.data.set(result);
    } catch (error) {
      if (ticket === this.run) this.error.set(this.toMessage(error));
    } finally {
      if (ticket === this.run) this.loading.set(false);
    }
  }

  reload(): Promise<void> { return this.lastArgs ? this.load(...this.lastArgs) : Promise.resolve(); }

  /** Forget everything (for example on sign-out) and ignore any load still in flight. */
  reset(): void { this.run++; this.lastArgs = null; this.data.set(null); this.error.set(''); this.loading.set(false); }
}

/**
 * One user-triggered operation (save, start, complete): `pending` while it runs, `error` if it failed.
 * `run()` resolves to the result, or `undefined` if it failed or was ignored because one is already running.
 */
export class AsyncAction<A extends unknown[], R> {
  readonly pending = signal(false);
  readonly error = signal('');

  constructor(private readonly action: (...args: A) => Promise<R>, private readonly toMessage: (error: unknown) => string = apiErrorMessage) {}

  async run(...args: A): Promise<R | undefined> {
    if (this.pending()) return undefined;
    this.pending.set(true);
    this.error.set('');
    try { return await this.action(...args); }
    catch (error) { this.error.set(this.toMessage(error)); return undefined; }
    finally { this.pending.set(false); }
  }

  clearError(): void { this.error.set(''); }
}
