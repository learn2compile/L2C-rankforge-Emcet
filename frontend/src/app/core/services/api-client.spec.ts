import { TestBed } from '@angular/core/testing';
import { API_BASE_URL } from '../config/api.config';
import { clearCsrfCookie, flushMicrotasks, http, providersForApiSpec } from '../testing/api-test-utils';
import { ApiClient } from './api-client';

describe('ApiClient', () => {
  beforeEach(() => { clearCsrfCookie(); TestBed.configureTestingModule({ providers: providersForApiSpec() }); });
  afterEach(() => { http().verify(); clearCsrfCookie(); });

  it('fetches a CSRF token before the first state-changing call, then reuses the cookie', async () => {
    const api = TestBed.inject(ApiClient);
    const done = api.post<{ ok: boolean }>('/study-plan/bonus');
    http().expectOne(`${API_BASE_URL}/auth/csrf`).flush({}, { headers: {} });
    document.cookie = 'rf_csrf=abc; path=/'; // the server's Set-Cookie
    await flushMicrotasks();
    const req = http().expectOne(`${API_BASE_URL}/study-plan/bonus`);
    expect(req.request.withCredentials).toBe(true);
    expect(req.request.headers.get('X-CSRF-Token')).toBe('abc');
    req.flush({ ok: true });
    expect(await done).toEqual({ ok: true });

    const second = api.put('/study-plan/goals', { dailyMinutes: 60, dailyQuestions: 20 });
    await flushMicrotasks();
    http().expectOne(`${API_BASE_URL}/study-plan/goals`).flush({});
    await second; // no second /auth/csrf call: verify() in afterEach would fail otherwise
  });

  it('does not fetch a token for reads', async () => {
    const read = TestBed.inject(ApiClient).get('/profile');
    http().expectOne(`${API_BASE_URL}/profile`).flush({ profile: {} });
    await read;
  });

  it('turns API and network failures into student-safe messages', () => {
    const api = TestBed.inject(ApiClient);
    expect(api.errorMessage(new Error('boom'))).toBe('boom');
    expect(api.errorMessage('x')).toBe('Something went wrong. Please try again.');
  });
});
