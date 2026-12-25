import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, computed, effect, inject, signal } from '@angular/core';
import { ApiClient } from '../../../core/services/api-client';
import { AuthService } from '../../../core/services/auth.service';
import { AsyncResource } from '../../../core/utils/async-resource';
import { CheckoutResponse, OrderStatus, PaymentHistory, PlansResponse, PremiumSummary, SimulatedPayment } from '../models/subscription.model';

/**
 * Client for /subscriptions and /payments, and the one place the app learns whether the student has Premium.
 * Premium is never decided here: `premium` only mirrors what the server reports, and the server enforces access on its own.
 */
@Injectable({ providedIn: 'root' })
export class SubscriptionService {
  private readonly api = inject(ApiClient);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly plans = new AsyncResource(() => this.api.get<PlansResponse>('/subscriptions/plans'));
  readonly history = new AsyncResource(() => this.api.get<PaymentHistory>('/payments/history?limit=20'));
  readonly premium = signal<PremiumSummary | null>(null);
  readonly premiumError = signal('');
  readonly isPremium = computed(() => this.premium()?.active === true);
  hasEntitlement(code: string): boolean { return this.premium()?.entitlements.some((e) => e.code === code) === true; }

  constructor() {
    const auth = inject(AuthService);
    effect(() => { if (auth.user() === null) { this.premium.set(null); this.plans.reset(); this.history.reset(); } });
  }

  loadPlans(): Promise<void> { return this.isBrowser ? this.plans.load() : Promise.resolve(); }
  loadHistory(): Promise<void> { return this.isBrowser ? this.history.load() : Promise.resolve(); }

  async refreshPremium(): Promise<void> {
    if (!this.isBrowser) return;
    try { this.premium.set(await this.api.get<PremiumSummary>('/subscriptions/me')); this.premiumError.set(''); }
    catch (error) { this.premiumError.set(this.api.errorMessage(error)); }
  }

  /** The key is created once per plan and kept until the server answers, so a timed-out request that is retried can never create a second order. */
  checkout(planCode: string): Promise<CheckoutResponse> {
    return this.api.post<CheckoutResponse>('/payments/checkout', { planCode }, { 'Idempotency-Key': this.keyFor(planCode) }).then((result) => { this.forgetKey(planCode); return result; });
  }
  status(orderId: string): Promise<OrderStatus> { return this.api.get<OrderStatus>(`/payments/orders/${encodeURIComponent(orderId)}/status`); }
  verify(orderId: string, providerPaymentId: string, signature: string): Promise<OrderStatus> {
    return this.api.post<OrderStatus>(`/payments/orders/${encodeURIComponent(orderId)}/verify`, { providerPaymentId, signature });
  }
  cancel(orderId: string): Promise<OrderStatus> { return this.api.post<OrderStatus>(`/payments/orders/${encodeURIComponent(orderId)}/cancel`); }
  /** Development only: the server exposes this route only while the built-in fake provider is configured. */
  simulate(orderId: string, outcome: 'captured' | 'failed' | 'pending', webhookOnly = false): Promise<SimulatedPayment> {
    return this.api.post<SimulatedPayment>('/payments/dev/simulate', { orderId, outcome, webhookOnly });
  }
  errorMessage(error: unknown): string { return this.api.errorMessage(error); }

  private storageKey = (planCode: string) => `rf_checkout_key:${planCode}`;
  private keyFor(planCode: string): string {
    const fresh = () => globalThis.crypto.randomUUID();
    try {
      const existing = sessionStorage.getItem(this.storageKey(planCode));
      if (existing) return existing;
      const created = fresh(); sessionStorage.setItem(this.storageKey(planCode), created); return created;
    } catch { return fresh(); }
  }
  private forgetKey(planCode: string): void { try { sessionStorage.removeItem(this.storageKey(planCode)); } catch { /* storage unavailable: nothing to forget */ } }
}
