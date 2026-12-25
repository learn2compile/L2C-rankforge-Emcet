import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EmptyStateComponent, ErrorStateComponent, LoadingStateComponent } from '../../../../shared/components/feedback/feedback-states.component';
import { PageHeaderComponent } from '../../../../shared/components/page-header/page-header.component';
import { OrderState } from '../../models/subscription.model';
import { SubscriptionService } from '../../services/subscription.service';
import { formatDate, formatMoney } from '../../utils/format';

const LABELS: Record<OrderState, string> = {
  paid: 'Paid', processing: 'Confirming', attempt_failed: 'Payment failed, can retry', awaiting_payment: 'Not paid yet',
  needs_review: 'Under review', expired: 'Expired', failed: 'Not completed', cancelled: 'Cancelled',
};

/** Screen: the student's own orders, newest first. Open one to see its status or finish paying. */
@Component({
  selector: 'app-payment-history-page',
  standalone: true,
  imports: [RouterLink, PageHeaderComponent, LoadingStateComponent, ErrorStateComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header eyebrow="Billing" title="Payment history" description="Every order you started, including ones you did not finish." />
    @switch (subs.history.status()) {
      @case ('loading') { <app-loading-state label="Loading payments" [count]="2" /> }
      @case ('error') { <app-error-state message="{{ subs.history.error() }}" (retry)="subs.history.reload()" /> }
      @case ('ready') {
        @if (subs.history.data()!.orders.length === 0) { <app-empty-state title="No payments yet" message="Orders you start will appear here." /> }
        @else {
          <ul class="orders">
            @for (o of subs.history.data()!.orders; track o.id) {
              <li><a [routerLink]="['/subscription/orders', o.id]">
                <span class="main"><strong>{{ o.plan.name }}</strong><span>{{ o.orderNumber }} · {{ date(o.createdAt) }}</span></span>
                <span class="side"><strong>{{ money(o.amountMinor, o.currency) }}</strong><span class="state" [class]="o.state">{{ label(o.state) }}</span></span>
              </a></li>
            }
          </ul>
        }
      }
    }
    <p><a class="link" routerLink="/subscription">Back to Subscription</a></p>
  `,
  styles: `
    :host { display: grid; gap: 16px; max-width: var(--page-max); margin: 0 auto; padding: 20px clamp(14px, 4vw, 40px) 32px; } .orders { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
    a { display: flex; justify-content: space-between; gap: 12px; padding: 14px 16px; border: 1px solid #e4e5df; border-radius: 14px; background: #fff; color: inherit; text-decoration: none; }
    .main, .side { display: grid; gap: 2px; min-width: 0; } .side { text-align: right; } span span, .main > span { color: #74786e; font-size: 12px; }
    .state { font-weight: 700; } .paid { color: #16794f !important; } .attempt_failed, .failed { color: #d94b4b !important; } .link { color: #e95418; font-weight: 700; }
  `,
})
export class PaymentHistoryPage implements OnInit {
  protected readonly subs = inject(SubscriptionService);
  protected money = formatMoney; protected date = formatDate; protected label = (s: OrderState) => LABELS[s];
  ngOnInit(): void { void this.subs.loadHistory(); }
}
