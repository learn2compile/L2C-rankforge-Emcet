import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { API_BASE_URL } from '../../../../core/config/api.config';
import { clearCsrfCookie, flushMicrotasks, http, providersForApiSpec, signInTestUser } from '../../../../core/testing/api-test-utils';
import { OrderState, OrderStatus, PremiumSummary } from '../../models/subscription.model';
import { RazorpayLoader, RazorpayOptions } from '../../services/razorpay-loader';
import { SubscriptionService } from '../../services/subscription.service';
import { OrderStatusPage } from './order-status';

const NOT_PREMIUM: PremiumSummary = { active: false, endsAt: null, entitlements: [], plan: null, lastPeriodEnd: null };
const PREMIUM: PremiumSummary = { active: true, endsAt: '2027-06-30T00:00:00Z', entitlements: [{ code: 'PREMIUM_MOCK_TESTS', endsAt: '2027-06-30T00:00:00Z' }], plan: { code: 'P', name: 'Premium Pass' }, lastPeriodEnd: '2027-06-30T00:00:00Z' };
const status = (state: OrderState, extra: Partial<OrderStatus> = {}): OrderStatus => ({
  order: { id: 'o1', orderNumber: 'RF-000001', status: state === 'paid' ? 'PAID' : 'PENDING', amountMinor: 49900, currency: 'INR', plan: { code: 'P', name: 'Premium Pass', durationDays: 365 }, createdAt: '2026-12-01T00:00:00Z', expiresAt: '2026-12-02T00:00:00Z' },
  state, lastAttempt: null, checkout: state === 'awaiting_payment' || state === 'attempt_failed' ? { provider: 'razorpay', keyId: 'rzp_test_x', providerOrderId: 'order_1' } : null,
  premium: state === 'paid' ? PREMIUM : NOT_PREMIUM, providerCheckedAt: null, checkedFresh: false, ...extra,
});
const URL = `${API_BASE_URL}/payments/orders/o1/status`;

class FakeRazorpay {
  options: RazorpayOptions | null = null; onFailed: ((m: string) => void) | null = null; loads = 0;
  load() { this.loads++; return Promise.resolve(); }
  open(options: RazorpayOptions, onFailed: (m: string) => void) { this.options = options; this.onFailed = onFailed; }
}

describe('OrderStatusPage', () => {
  let razorpay: FakeRazorpay;
  beforeEach(() => {
    razorpay = new FakeRazorpay();
    TestBed.configureTestingModule({
      imports: [OrderStatusPage],
      providers: [...providersForApiSpec(), { provide: RazorpayLoader, useValue: razorpay }, { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ orderId: 'o1' }) } } }],
    });
    signInTestUser();
  });
  afterEach(() => { http().verify(); clearCsrfCookie(); vi.useRealTimers(); });

  async function open(first: OrderStatus) {
    const fixture = TestBed.createComponent(OrderStatusPage);
    fixture.detectChanges();
    http().expectOne(URL).flush(first);
    await flushMicrotasks(); fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, text: () => (fixture.nativeElement as HTMLElement).textContent ?? '' };
  }
  const button = (el: HTMLElement, label: RegExp) => Array.from(el.querySelectorAll('button')).find((b) => label.test(b.textContent ?? ''));

  it('shows Premium and offers no payment button once the server reports the order paid', async () => {
    const { el, text } = await open(status('paid'));
    expect(text()).toContain('Premium is active');
    expect(text()).toContain('Full-length mock tests');
    expect(button(el, /pay/i)).toBeUndefined();
    expect(TestBed.inject(SubscriptionService).isPremium()).toBe(true);
  });

  it('opens the payment window with only server-provided values, then verifies the signed return with the server', async () => {
    const { fixture, el } = await open(status('awaiting_payment'));
    expect(button(el, /Pay ₹499/)).toBeDefined();
    button(el, /Pay ₹499/)!.click();
    await flushMicrotasks();
    const o = razorpay.options!;
    expect(o.key).toBe('rzp_test_x'); expect(o.order_id).toBe('order_1'); expect(razorpay.loads).toBe(1);
    expect(Object.keys(o)).not.toContain('amount'); // the amount belongs to the server's order, not to the browser
    o.handler({ razorpay_payment_id: 'pay_123456', razorpay_order_id: 'order_1', razorpay_signature: 'a'.repeat(64) });
    await flushMicrotasks();
    const verify = http().expectOne(`${API_BASE_URL}/payments/orders/o1/verify`);
    expect(verify.request.body).toEqual({ providerPaymentId: 'pay_123456', signature: 'a'.repeat(64) });
    verify.flush(status('paid'));
    await flushMicrotasks(); fixture.detectChanges();
    expect(el.textContent).toContain('Payment received');
  });

  it('does not call a lost confirmation a failure: it says do not pay again and keeps watching', async () => {
    const { fixture, el } = await open(status('awaiting_payment'));
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] }); // after the page is open: the helper above waits on real timers
    button(el, /Pay ₹499/)!.click(); await vi.advanceTimersByTimeAsync(0);
    razorpay.options!.handler({ razorpay_payment_id: 'pay_123456', razorpay_order_id: 'order_1', razorpay_signature: 'b'.repeat(64) });
    await vi.advanceTimersByTimeAsync(0);
    http().expectOne(`${API_BASE_URL}/payments/orders/o1/verify`).error(new ProgressEvent('error'), { status: 0 });
    await vi.advanceTimersByTimeAsync(0);
    http().expectOne(URL).flush(status('processing')); // the immediate re-check
    await vi.advanceTimersByTimeAsync(0); fixture.detectChanges();
    expect(el.textContent).toContain('Do not pay again');
    expect(el.textContent).not.toContain('did not go through');
    expect(button(el, /Pay ₹499/)).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2000); // polling goes on
    http().expectOne(URL).flush(status('paid'));
    await vi.advanceTimersByTimeAsync(0); fixture.detectChanges();
    expect(el.textContent).toContain('Payment received');
  });

  it('polls a processing payment with growing waits and stops when it is paid', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    const fixture = TestBed.createComponent(OrderStatusPage); fixture.detectChanges();
    http().expectOne(URL).flush(status('processing')); await vi.advanceTimersByTimeAsync(0); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Please do not pay again');
    await vi.advanceTimersByTimeAsync(1999); http().expectNone(URL);
    await vi.advanceTimersByTimeAsync(1); http().expectOne(URL).flush(status('processing')); await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(2999); http().expectNone(URL); // the second wait is 3 s: the waits grow
    await vi.advanceTimersByTimeAsync(1); http().expectOne(URL).flush(status('paid')); await vi.advanceTimersByTimeAsync(0); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Payment received');
    await vi.advanceTimersByTimeAsync(60_000); http().expectNone(URL); // no polling after success
  });

  it('closing the payment window is not a failure: it explains, re-checks once and allows another try', async () => {
    const { fixture, el } = await open(status('awaiting_payment'));
    button(el, /Pay ₹499/)!.click(); await flushMicrotasks();
    razorpay.options!.modal!.ondismiss!(); await flushMicrotasks();
    http().expectOne(URL).flush(status('awaiting_payment')); await flushMicrotasks(); fixture.detectChanges();
    expect(el.textContent).toContain('nothing was charged');
    expect(button(el, /Pay ₹499/)).toBeDefined();
  });

  it('a failed attempt keeps the same order open for retry and shows the reason', async () => {
    const { el } = await open(status('attempt_failed', { lastAttempt: { status: 'FAILED', method: 'upi', failureCode: 'x', message: 'Your bank declined the payment.', at: '2026-12-01T00:00:00Z' } }));
    expect(el.textContent).toContain('Your bank declined the payment.');
    expect(button(el, /Try payment again/)).toBeDefined();
  });

  it('an order under review unlocks nothing and offers no payment', async () => {
    const { el } = await open(status('needs_review'));
    expect(el.textContent).toContain('RF-000001'); expect(button(el, /pay/i)).toBeUndefined();
    expect(TestBed.inject(SubscriptionService).isPremium()).toBe(false);
  });

  it('shows a retryable error when the status cannot be loaded', async () => {
    const fixture = TestBed.createComponent(OrderStatusPage); fixture.detectChanges();
    http().expectOne(URL).error(new ProgressEvent('error'), { status: 0 });
    await flushMicrotasks(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-error-state')).not.toBeNull();
  });

  it('shows the simulator only for the built-in fake provider, labelled as development only', async () => {
    const { el } = await open(status('awaiting_payment', { checkout: { provider: 'fake', keyId: null, providerOrderId: 'order_f1' } }));
    expect(el.querySelector('.dev')?.textContent).toContain('development only');
    const real = await open(status('awaiting_payment'));
    expect(real.el.querySelector('.dev')).toBeNull();
  });
});
