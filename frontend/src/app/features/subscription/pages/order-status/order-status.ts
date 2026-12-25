import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from '../../../../core/services/auth.service';
import { NetworkStatusService } from '../../../../core/services/network-status.service';
import { AsyncAction } from '../../../../core/utils/async-resource';
import { ErrorStateComponent, LoadingStateComponent } from '../../../../shared/components/feedback/feedback-states.component';
import { NoticeComponent } from '../../../../shared/components/notice/notice.component';
import { PageHeaderComponent } from '../../../../shared/components/page-header/page-header.component';
import { ToastService } from '../../../../shared/components/toast/toast.service';
import { OrderState, OrderStatus } from '../../models/subscription.model';
import { RazorpayLoader } from '../../services/razorpay-loader';
import { SubscriptionService } from '../../services/subscription.service';
import { entitlementLabel, formatDate, formatDuration, formatMoney } from '../../utils/format';

/** Seconds to wait before each status check while a payment is unconfirmed: quick at first, then calmer. */
export const POLL_DELAYS_SECONDS = [2, 3, 5, 8, 13, 15];
/** After this long we stop asking and tell the student it will finish on its own. The server keeps checking regardless. */
export const POLL_GIVE_UP_MS = 5 * 60_000;
const SETTLED: readonly OrderState[] = ['paid', 'expired', 'failed', 'cancelled', 'needs_review'];

/**
 * Screen: one payment. It is both where the student pays and where we show what happened, so it can be reopened any time:
 * after closing the payment window, pressing Back, losing the connection or refreshing. The page never decides that a
 * payment worked. It shows what the server reports, and the server only believes the payment provider.
 */
@Component({
  selector: 'app-order-status-page',
  standalone: true,
  imports: [RouterLink, NoticeComponent, PageHeaderComponent, LoadingStateComponent, ErrorStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header eyebrow="Payment" title="Your payment" [description]="order() ? order()!.plan.name + ' · ' + money(order()!.amountMinor, order()!.currency) + ' · ' + order()!.orderNumber : ''" />

    @if (loading()) { <app-loading-state label="Checking your payment" [count]="1" /> }
    @else if (loadError() && !status()) { <app-error-state message="{{ loadError() }}" (retry)="refresh()" /> }

    @if (status(); as s) {
      @switch (s.state) {
        @case ('paid') {
          <app-notice variant="success" title="Payment received. Premium is active">
            {{ s.order.plan.name }} is active until {{ date(s.premium.endsAt) }}.
            @if (s.premium.entitlements.length) { You now have: {{ labels(s) }}. }
          </app-notice>
          <p class="actions"><a class="primary" routerLink="/home">Start studying</a> <a class="link" routerLink="/subscription">View your plan</a></p>
        }
        @case ('processing') {
          <app-notice variant="pending" title="We are confirming your payment">
            Please do not pay again. Banks can take a minute or two. This page checks automatically, and Premium switches on as soon as the payment is confirmed. You can leave this page. It will still finish.
            @if (gaveUp()) { <p>This is taking longer than usual. Your payment is safe and will be confirmed automatically. Check back from <a class="link" routerLink="/subscription">Subscription</a> in a few minutes.</p> }
          </app-notice>
          @if (!gaveUp()) { <p class="hint" role="status">Checking… ({{ checks() }})</p> } @else { <button type="button" class="secondary" (click)="refresh()">Check again</button> }
        }
        @case ('attempt_failed') {
          <app-notice variant="error" title="That payment did not go through">
            {{ s.lastAttempt?.message || 'The bank or app declined it.' }} If money was deducted, it is returned by your bank, usually within a few days. You can try again on this order.
          </app-notice>
        }
        @case ('needs_review') {
          <app-notice variant="info" title="We are checking this payment">
            Something about this payment needs a person to look at it, so Premium has not been switched on automatically. If money left your account, it is not lost. Please keep order number {{ s.order.orderNumber }} and contact support.
          </app-notice>
        }
        @case ('expired') { <app-notice variant="info" title="This order expired">It was not paid in time, so nothing was charged. You can start a new order.</app-notice> }
        @case ('failed') { <app-notice variant="error" title="This order did not complete">No successful payment was recorded. You can start a new order.</app-notice> }
        @case ('cancelled') { <app-notice variant="info" title="This order was cancelled">Nothing was charged.</app-notice> }
        @case ('awaiting_payment') {
          <app-notice variant="info" title="Ready to pay">Your price is locked at {{ money(s.order.amountMinor, s.order.currency) }} for {{ duration(s.order.plan.durationDays) }} of Premium. If you close the payment window, nothing is charged and you can come back to this page.</app-notice>
        }
      }

      @if (notice()) { <app-notice [variant]="noticeKind()">{{ notice() }}</app-notice> }
      @if (pay.error()) { <app-notice variant="error">{{ pay.error() }}</app-notice> }
      @if (cancel.error()) { <app-notice variant="error">{{ cancel.error() }}</app-notice> }
      @if (!network.online()) { <app-notice variant="info">You are offline. Checks resume when you reconnect. Nothing is lost.</app-notice> }

      @if (canPay()) {
        <div class="actions">
          <button type="button" class="primary" [disabled]="pay.pending() || !network.online()" (click)="payNow()">{{ pay.pending() ? 'Opening payment…' : (s.state === 'attempt_failed' ? 'Try payment again' : 'Pay ' + money(s.order.amountMinor, s.order.currency)) }}</button>
          <button type="button" class="secondary" [disabled]="cancel.pending()" (click)="cancelOrder()">Cancel this order</button>
        </div>
        <p class="hint">Card, UPI and netbanking details are entered in the payment provider's secure window. RankForge never sees them.</p>
      }

      @if (['expired', 'failed', 'cancelled'].includes(s.state)) { <p class="actions"><a class="primary" routerLink="/subscription">Choose a plan</a></p> }

      @if (s.checkout?.provider === 'fake' && s.state !== 'paid') {
        <section class="dev" aria-label="Development simulator">
          <h2>Simulated payment (development only)</h2>
          <p>No real payment provider is connected, so no money moves. These buttons drive the same server code a real payment would.</p>
          <div class="actions">
            <button type="button" class="secondary" [disabled]="sim.pending()" (click)="sim.run('captured', false)">Simulate success</button>
            <button type="button" class="secondary" [disabled]="sim.pending()" (click)="sim.run('captured', true)">Success, browser closed (webhook only)</button>
            <button type="button" class="secondary" [disabled]="sim.pending()" (click)="sim.run('failed', false)">Simulate failure</button>
          </div>
        </section>
      }
    }
    <p class="links"><a class="link" routerLink="/subscription">Subscription</a> · <a class="link" routerLink="/subscription/history">Payment history</a></p>
  `,
  styles: `
    :host { display: grid; gap: 16px; max-width: var(--page-max); margin: 0 auto; padding: 20px clamp(14px, 4vw, 40px) 32px; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; margin: 0; align-items: center; }
    .primary, .secondary { min-height: 46px; padding: 0 18px; border-radius: 12px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; text-decoration: none; }
    .primary { border: 0; background: #e95418; color: #fff; } .secondary { border: 1px solid #d8d9d2; background: #fff; color: #22241f; }
    button:disabled { opacity: .55; cursor: not-allowed; }
    .hint { margin: 0; color: #74786e; font-size: 13px; } .link { color: #e95418; font-weight: 700; } .links { margin: 0; }
    .dev { border: 2px dashed #d8b45a; background: #fffbea; border-radius: 16px; padding: 16px; display: grid; gap: 8px; }
    .dev h2 { margin: 0; font-size: 15px; } .dev p { margin: 0; font-size: 13px; color: #62665c; }
  `,
})
export class OrderStatusPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  protected readonly subs = inject(SubscriptionService);
  protected readonly network = inject(NetworkStatusService);
  private readonly razorpay = inject(RazorpayLoader);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);

  protected readonly status = signal<OrderStatus | null>(null);
  protected readonly order = computed(() => this.status()?.order ?? null);
  protected readonly loading = signal(true);
  protected readonly loadError = signal('');
  protected readonly notice = signal('');
  protected readonly noticeKind = signal<'info' | 'pending' | 'error'>('info');
  protected readonly checks = signal(0);
  protected readonly gaveUp = signal(false);
  protected readonly canPay = computed(() => { const s = this.status(); return !!s && ['awaiting_payment', 'attempt_failed'].includes(s.state) && !!s.checkout; });

  private orderId = '';
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pollStarted = 0;
  private polling = false;
  private destroyed = false;

  protected readonly pay = new AsyncAction(() => this.openCheckout(), (e) => (e instanceof Error ? e.message : this.subs.errorMessage(e)));
  protected readonly cancel = new AsyncAction(async () => { this.apply(await this.subs.cancel(this.orderId)); }, (e) => this.subs.errorMessage(e));
  protected readonly sim = new AsyncAction(async (outcome: 'captured' | 'failed', webhookOnly: boolean) => this.runSimulation(outcome, webhookOnly), (e) => this.subs.errorMessage(e));

  protected money = formatMoney; protected duration = formatDuration; protected date = formatDate;
  protected labels = (s: OrderStatus) => s.premium.entitlements.map((e) => entitlementLabel(e.code)).join(', ');

  constructor() { inject(DestroyRef).onDestroy(() => { this.destroyed = true; this.stopPolling(); }); }

  ngOnInit(): void { this.orderId = this.route.snapshot.paramMap.get('orderId') ?? ''; void this.refresh(); }

  protected async refresh(): Promise<void> {
    this.loadError.set('');
    try { this.apply(await this.subs.status(this.orderId)); }
    catch (error) { this.loadError.set(this.subs.errorMessage(error)); }
    finally { this.loading.set(false); }
  }

  /** Takes a status from the server and decides whether to keep watching. */
  private apply(next: OrderStatus): void {
    const wasPaid = this.status()?.state === 'paid';
    this.status.set(next); this.loadError.set('');
    if (next.state === 'paid') {
      this.subs.premium.set(next.premium); this.stopPolling(); this.notice.set('');
      if (!wasPaid) this.toast.success('Premium is active.');
    } else if (next.state === 'processing') this.startPolling();
    else this.stopPolling();
  }

  private startPolling(): void {
    if (this.polling || this.destroyed) return;
    this.polling = true; this.pollStarted = Date.now(); this.gaveUp.set(false); this.checks.set(0); this.schedule(0);
  }
  private stopPolling(): void { this.polling = false; if (this.timer) clearTimeout(this.timer); this.timer = null; }
  private schedule(attempt: number): void {
    const wait = POLL_DELAYS_SECONDS[Math.min(attempt, POLL_DELAYS_SECONDS.length - 1)] * 1000;
    this.timer = setTimeout(() => void this.poll(attempt), wait);
  }
  private async poll(attempt: number): Promise<void> {
    if (!this.polling || this.destroyed) return;
    if (Date.now() - this.pollStarted > POLL_GIVE_UP_MS) { this.stopPolling(); this.gaveUp.set(true); return; }
    if (this.network.online()) {
      try { this.checks.update((n) => n + 1); const next = await this.subs.status(this.orderId); if (!this.polling) return; this.apply(next); if (this.polling) this.schedule(attempt + 1); return; }
      catch { /* a failed check changes nothing: keep waiting */ }
    }
    if (this.polling) this.schedule(attempt + 1);
  }

  protected async payNow(): Promise<void> { this.notice.set(''); await this.pay.run(); }

  private async openCheckout(): Promise<void> {
    const info = this.status()?.checkout;
    const s = this.status();
    if (!info || !s) throw new Error('This order can no longer be paid. Start a new one from Subscription.');
    if (info.provider === 'fake') throw new Error('Use the simulated payment buttons below. No real payment provider is connected.');
    if (!info.keyId) throw new Error('Payments are not available right now. Nothing was charged.');
    await this.razorpay.load();
    const user = this.auth.user();
    this.razorpay.open({
      key: info.keyId, order_id: info.providerOrderId, name: 'RankForge', description: s.order.plan.name,
      prefill: { name: user?.name ?? undefined, email: user?.email ?? undefined, contact: user?.phone ?? undefined }, theme: { color: '#e95418' },
      handler: (response) => void this.onPaid(response.razorpay_payment_id, response.razorpay_signature),
      modal: { ondismiss: () => void this.onDismissed() },
    }, (message) => void this.onAttemptFailed(message));
  }

  /** The window says it succeeded. That is only a hint: the server checks the signature and asks the provider before unlocking anything. */
  private async onPaid(paymentId: string, signature: string): Promise<void> {
    this.notice.set('Confirming your payment…'); this.noticeKind.set('pending');
    try { this.apply(await this.subs.verify(this.orderId, paymentId, signature)); if (this.status()?.state !== 'paid') this.notice.set(''); }
    catch (error) {
      // The request may have failed on the way while the payment itself went through, so watch the order rather than report a failure.
      this.notice.set('We could not reach RankForge to confirm just now, but your payment may have gone through. Do not pay again. We are checking.'); this.noticeKind.set('pending');
      void this.subs.status(this.orderId).then((next) => this.apply(next)).catch(() => undefined);
      this.status.update((s) => s && s.state !== 'paid' ? { ...s, state: 'processing' } : s);
      this.startPolling();
      void error;
    }
  }
  private async onDismissed(): Promise<void> {
    if (this.status()?.state === 'paid') return;
    this.notice.set('You closed the payment window. If you did not complete the payment, nothing was charged. You can pay when you are ready.'); this.noticeKind.set('info');
    await this.refresh(); // the payment may have completed just before the window closed
  }
  private async onAttemptFailed(message: string): Promise<void> {
    this.notice.set(`${message} Nothing is unlocked. You can try again.`); this.noticeKind.set('error');
    await this.refresh();
  }

  protected async cancelOrder(): Promise<void> { this.notice.set(''); await this.cancel.run(); }

  private async runSimulation(outcome: 'captured' | 'failed', webhookOnly: boolean): Promise<void> {
    // A failed attempt has no signed return to send, so the simulator reports it the way a provider would: by webhook.
    const result = await this.subs.simulate(this.orderId, outcome, webhookOnly || outcome === 'failed');
    if (result.providerPaymentId && result.signature && outcome === 'captured') await this.onPaid(result.providerPaymentId, result.signature);
    else await this.refresh();
  }
}
