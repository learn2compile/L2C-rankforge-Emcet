import { HttpClient } from '@angular/common/http';
import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../config/api.config';
import { apiErrorMessage } from '../utils/api-error';
import { readCookie } from '../utils/cookies';

/**
 * Thin typed wrapper over HttpClient for feature services. It makes sure a CSRF cookie exists before
 * any state-changing call (the cookie expires after two hours) so feature services never deal with it.
 */
@Injectable({ providedIn: 'root' })
export class ApiClient {
  private readonly http = inject(HttpClient);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private csrfRequest: Promise<unknown> | null = null;

  get<T>(path: string): Promise<T> {
    return firstValueFrom(this.http.get<T>(`${API_BASE_URL}${path}`, { withCredentials: true }));
  }
  /** `headers` is for the few calls that need one (for example `Idempotency-Key` on checkout). */
  async post<T>(path: string, body: unknown = {}, headers: Record<string, string> = {}): Promise<T> {
    await this.ensureCsrf();
    return firstValueFrom(this.http.post<T>(`${API_BASE_URL}${path}`, body, { withCredentials: true, headers }));
  }
  async put<T>(path: string, body: unknown = {}): Promise<T> {
    await this.ensureCsrf();
    return firstValueFrom(this.http.put<T>(`${API_BASE_URL}${path}`, body, { withCredentials: true }));
  }
  async delete<T>(path: string): Promise<T> {
    await this.ensureCsrf();
    return firstValueFrom(this.http.delete<T>(`${API_BASE_URL}${path}`, { withCredentials: true }));
  }
  errorMessage(error: unknown): string { return apiErrorMessage(error); }

  private async ensureCsrf(): Promise<void> {
    if (!this.isBrowser || readCookie('rf_csrf')) return;
    this.csrfRequest ??= firstValueFrom(this.http.get(`${API_BASE_URL}/auth/csrf`, { withCredentials: true })).finally(() => { this.csrfRequest = null; });
    await this.csrfRequest;
  }
}
