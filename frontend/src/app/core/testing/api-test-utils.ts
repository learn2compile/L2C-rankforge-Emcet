import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Routes } from '@angular/router';
import { csrfInterceptor } from '../interceptors/csrf.interceptor';
import { unauthorizedInterceptor } from '../interceptors/unauthorized.interceptor';
import { AuthService } from '../services/auth.service';

/** Shared setup for component specs: routing, mocked HTTP, and a signed-in student. */
export function providersForApiSpec(routes: Routes = []) {
  return [provideRouter(routes), provideHttpClient(withInterceptors([csrfInterceptor, unauthorizedInterceptor])), provideHttpClientTesting()];
}
export function signInTestUser(): void {
  document.cookie = 'rf_csrf=test-token; path=/'; // a signed-in browser already holds the CSRF cookie
  TestBed.inject(AuthService).user.set({ id: 'u1', name: 'Asha Rao', email: 'asha@example.com', phone: null, emailVerified: true, phoneVerified: false });
}
export const http = () => TestBed.inject(HttpTestingController);
export const flushMicrotasks = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
export const clearCsrfCookie = () => { document.cookie = 'rf_csrf=; path=/; max-age=0'; };
