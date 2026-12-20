import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ToastService } from '../../shared/components/toast/toast.service';
import { GlobalErrorHandler } from './global-error-handler';

describe('GlobalErrorHandler', () => {
  let handler: GlobalErrorHandler; let toast: ToastService;
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    TestBed.configureTestingModule({ providers: [GlobalErrorHandler] });
    handler = TestBed.inject(GlobalErrorHandler); toast = TestBed.inject(ToastService);
  });
  afterEach(() => vi.restoreAllMocks());

  it('logs the real error but shows the student a generic message', () => {
    handler.handleError(new Error('Cannot read properties of undefined'));
    expect(console.error).toHaveBeenCalled();
    expect(toast.toasts()[0].message).toContain('Something unexpected happened');
    expect(toast.toasts()[0].message).not.toContain('undefined');
  });

  it('suggests a refresh when a lazy-loaded file could not be fetched', () => {
    handler.handleError(new Error('Failed to fetch dynamically imported module: /chunk-ABC.js'));
    expect(toast.toasts()[0].message).toContain('Please refresh');
  });

  it('leaves HTTP errors to the screen that made the request, and does not repeat itself every second', () => {
    handler.handleError(new HttpErrorResponse({ status: 500 }));
    expect(toast.toasts().length).toBe(0);
    handler.handleError(new Error('a')); handler.handleError(new Error('b'));
    expect(toast.toasts().length).toBe(1);
  });
});
