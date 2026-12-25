import { ChangeDetectionStrategy, Component, OnInit, computed, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AsyncAction } from '../../../../core/utils/async-resource';
import { EmptyStateComponent, ErrorStateComponent, LoadingStateComponent } from '../../../../shared/components/feedback/feedback-states.component';
import { NoticeComponent } from '../../../../shared/components/notice/notice.component';
import { PageHeaderComponent } from '../../../../shared/components/page-header/page-header.component';
import { NetworkStatusService } from '../../../../core/services/network-status.service';
import { CheckoutResponse, Plan } from '../../models/subscription.model';
import { SubscriptionService } from '../../services/subscription.service';
import { entitlementLabel, formatDate, formatDuration, formatMoney } from '../../utils/format';

/**
 * Screen: Subscription. Shows the student's current Premium state, any payment still in progress, and the plans the server
 * offers (with the server's prices). Buying creates an order on the server and moves to its status page, where payment happens.
 */
@Component({
  selector: 'app-plans-page',
  standalone: true,
  imports: [RouterLink, NoticeComponent, PageHeaderComponent, LoadingStateComponent, ErrorStateComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header eyebrow="Your plan" title="Subscription" description="Premium unlocks the extra tools. Prices and what each plan includes come from RankForge's server." />

    @if (subs.isPremium()) {
      <app-notice variant="success" title="Premium is active">
        {{ subs.premium()?.plan?.name }} · active until {{ date(subs.premium()?.endsAt) }}. Buying again adds time after your current end date.
      </app-notice>
    } @else if (subs.premiumError()) {
      <app-notice variant="error">We could not check your Premium status. {{ subs.premiumError() }}</app-notice>
    }

    @if (unfinished(); as order) {
      <app-notice variant="pending" title="You have a payment in progress">
        {{ order.plan.name }} · {{ money(order.amountMinor, order.currency) }}. If you already paid, do not pay again: open it and we will confirm it.
        <p><a class="link" [routerLink]="['/subscription/orders', order.id]">Open this payment</a></p>
      </app-notice>
    }

    @if (!network.online()) { <app-notice variant="info">You are offline. Plans are shown when you reconnect.</app-notice> }

    @switch (subs.plans.status()) {
      @case ('loading') { <app-loading-state label="Loading plans" [count]="2" /> }
      @case ('error') { <app-error-state message="{{ subs.plans.error() }}" (retry)="subs.plans.reload()" /> }
      @case ('ready') {
        @if (plans().length === 0) {
          <app-empty-state title="Premium plans are not on sale yet" message="No plan is open for purchase right now. Nothing here can charge you. Everything on RankForge that is free today stays free." />
        } @else {
          <div class="plans">
            @for (plan of plans(); track plan.code) {
              <article class="plan">
                <h2>{{ plan.name }}</h2>
                <p class="price">{{ money(plan.amountMinor, plan.currency) }} <span>for {{ duration(plan.durationDays) }}</span></p>
                @if (plan.description) { <p class="desc">{{ plan.description }}</p> }
                <ul>@for (code of plan.entitlements; track code) { <li>{{ label(code) }}</li> }</ul>
                <p class="fine">One-time payment. It does not renew by itself.</p>
                <button type="button" class="buy" [disabled]="buying.pending() || !network.online()" (click)="buy(plan)">{{ buying.pending() && selected === plan.code ? 'Preparing your order…' : 'Buy ' + plan.name }}</button>
              </article>
            }
          </div>
        }
      }
    }

    @if (buying.error()) { <app-notice variant="error" title="Could not start the payment">{{ buying.error() }}</app-notice> }
    <p class="links"><a class="link" routerLink="/subscription/history">Payment history</a></p>
  `,
  styles: `
    :host { display: grid; gap: 18px; max-width: var(--page-max); margin: 0 auto; padding: 20px clamp(14px, 4vw, 40px) 32px; }
    .plans { display: grid; gap: 14px; } @media (min-width: 720px) { .plans { grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); } }
    .plan { border: 1px solid #e4e5df; border-radius: 18px; padding: 20px; background: #fff; display: grid; gap: 8px; }
    h2 { margin: 0; font-size: 18px; } .price { margin: 0; font-size: 28px; font-weight: 800; } .price span { font-size: 13px; font-weight: 500; color: #74786e; }
    .desc, .fine { margin: 0; color: #62665c; font-size: 14px; } .fine { font-size: 12px; }
    ul { margin: 4px 0; padding-left: 18px; font-size: 14px; line-height: 1.8; }
    .buy { min-height: 46px; border: 0; border-radius: 12px; background: #e95418; color: #fff; font-weight: 700; cursor: pointer; }
    .buy:disabled { opacity: .55; cursor: not-allowed; }
    .link { color: #e95418; font-weight: 700; } .links { margin: 0; }
  `,
})
export class PlansPage implements OnInit {
  protected readonly subs = inject(SubscriptionService);
  protected readonly network = inject(NetworkStatusService);
  private readonly router = inject(Router);
  protected selected = '';

  protected readonly plans = computed<Plan[]>(() => this.subs.plans.data()?.plans ?? []);
  /** An order the student started and has not finished. They are sent back to it instead of being charged twice. */
  protected readonly unfinished = computed(() => this.subs.history.data()?.orders.find((o) => ['awaiting_payment', 'processing', 'attempt_failed', 'needs_review'].includes(o.state)) ?? null);

  protected readonly buying = new AsyncAction(async (plan: Plan): Promise<CheckoutResponse> => this.subs.checkout(plan.code), (e) => this.subs.errorMessage(e));

  protected money = formatMoney; protected duration = formatDuration; protected label = entitlementLabel; protected date = formatDate;

  ngOnInit(): void { void this.subs.loadPlans(); void this.subs.refreshPremium(); void this.subs.loadHistory(); }

  protected async buy(plan: Plan): Promise<void> {
    this.selected = plan.code;
    const result = await this.buying.run(plan);
    if (result) await this.router.navigate(['/subscription/orders', result.order.id]);
  }
}
