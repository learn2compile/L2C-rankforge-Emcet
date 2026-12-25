import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { API_BASE_URL } from '../../../../core/config/api.config';
import { clearCsrfCookie, flushMicrotasks, http, providersForApiSpec, signInTestUser } from '../../../../core/testing/api-test-utils';
import { PlansPage } from './plans';

const plan = { code: 'PASS_1Y', name: 'Premium Pass', description: null, amountMinor: 49900, currency: 'INR', durationDays: 365, entitlements: ['PREMIUM_MOCK_TESTS'] };
const none = { active: false, endsAt: null, entitlements: [], plan: null, lastPeriodEnd: null };
const emptyHistory = { page: 1, limit: 20, total: 0, orders: [] };

describe('PlansPage', () => {
  beforeEach(() => { TestBed.configureTestingModule({ imports: [PlansPage], providers: providersForApiSpec([{ path: '**', children: [] }]) }); signInTestUser(); sessionStorage.clear(); });
  afterEach(() => { http().verify(); clearCsrfCookie(); });

  async function open(plans: unknown[], history: object = emptyHistory, premium: object = none) {
    const fixture = TestBed.createComponent(PlansPage); fixture.detectChanges();
    http().expectOne(`${API_BASE_URL}/subscriptions/plans`).flush({ plans });
    http().expectOne(`${API_BASE_URL}/subscriptions/me`).flush(premium);
    http().expectOne(`${API_BASE_URL}/payments/history?limit=20`).flush(history);
    await flushMicrotasks(); fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('says plainly when nothing is on sale and offers nothing to click', async () => {
    const { el } = await open([]);
    expect(el.textContent).toContain('not on sale yet'); expect(el.querySelector('button.buy')).toBeNull();
  });

  it('shows the server price and creates the order with an idempotency key, then opens the order page', async () => {
    const { fixture, el } = await open([plan]);
    expect(el.textContent).toContain('₹499'); expect(el.textContent).toContain('1 year'); expect(el.textContent).toContain('Full-length mock tests');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    (el.querySelector('button.buy') as HTMLButtonElement).click(); await flushMicrotasks();
    const req = http().expectOne(`${API_BASE_URL}/payments/checkout`);
    expect(req.request.body).toEqual({ planCode: 'PASS_1Y' }); // only the plan code: never a price
    expect(req.request.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
    req.flush({ order: { id: 'o1' }, checkout: null }); await flushMicrotasks(); fixture.detectChanges();
    expect(navigate).toHaveBeenCalledWith(['/subscription/orders', 'o1']);
  });

  it('a retry after a timeout reuses the same idempotency key, so it cannot create a second order', async () => {
    const { fixture, el } = await open([plan]);
    const click = async () => { (el.querySelector('button.buy') as HTMLButtonElement).click(); await flushMicrotasks(); return http().expectOne(`${API_BASE_URL}/payments/checkout`); };
    const first = await click(); const key = first.request.headers.get('Idempotency-Key');
    first.error(new ProgressEvent('timeout'), { status: 0 }); await flushMicrotasks(); fixture.detectChanges();
    expect(el.textContent).toContain('Could not start the payment');
    const second = await click();
    expect(second.request.headers.get('Idempotency-Key')).toBe(key);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    second.flush({ order: { id: 'o1' }, checkout: null }); await flushMicrotasks();
  });

  it('points back to an unfinished payment instead of inviting a second one', async () => {
    const order = { id: 'o9', orderNumber: 'RF-000009', status: 'PENDING', amountMinor: 49900, currency: 'INR', plan: { code: 'PASS_1Y', name: 'Premium Pass', durationDays: 365 }, createdAt: '', expiresAt: '', state: 'processing' };
    const { el } = await open([plan], { ...emptyHistory, total: 1, orders: [order] });
    expect(el.textContent).toContain('payment in progress'); expect(el.textContent).toContain('do not pay again');
    expect(el.querySelector('a[href="/subscription/orders/o9"]')).not.toBeNull();
  });

  it('shows when Premium is active and until when', async () => {
    const { el } = await open([plan], emptyHistory, { active: true, endsAt: '2027-06-30T00:00:00Z', entitlements: [{ code: 'PREMIUM_MOCK_TESTS', endsAt: '2027-06-30T00:00:00Z' }], plan: { code: 'PASS_1Y', name: 'Premium Pass' }, lastPeriodEnd: null });
    expect(el.textContent).toContain('Premium is active'); expect(el.textContent).toContain('2027');
  });
});
