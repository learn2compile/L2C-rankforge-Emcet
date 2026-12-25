/** Shapes returned by /subscriptions and /payments. Amounts are integer paise; only the server decides them. */
export interface Plan { code: string; name: string; description: string | null; amountMinor: number; currency: string; durationDays: number; entitlements: string[] }
export interface PlansResponse { plans: Plan[] }

export interface Entitlement { code: string; endsAt: string }
export interface PremiumSummary { active: boolean; endsAt: string | null; entitlements: Entitlement[]; plan: { code: string; name: string } | null; lastPeriodEnd: string | null }

export type OrderState = 'paid' | 'processing' | 'attempt_failed' | 'awaiting_payment' | 'needs_review' | 'expired' | 'failed' | 'cancelled';

export interface OrderView {
  id: string; orderNumber: string; status: string; amountMinor: number; currency: string;
  plan: { code: string; name: string; durationDays: number }; createdAt: string; expiresAt: string;
}
/** What the payment window needs to open. Present only while the order can still be paid. */
export interface CheckoutInfo { provider: string; keyId: string | null; providerOrderId: string }
export interface CheckoutResponse { order: OrderView; checkout: CheckoutInfo | null }

export interface OrderStatus {
  order: OrderView; state: OrderState;
  lastAttempt: { status: string; method: string | null; failureCode: string | null; message: string | null; at: string } | null;
  checkout: CheckoutInfo | null; premium: PremiumSummary; providerCheckedAt: string | null; checkedFresh: boolean;
}

export interface PaymentHistory { page: number; limit: number; total: number; orders: (OrderView & { state: OrderState })[] }
export interface SimulatedPayment { simulated: true; providerPaymentId?: string; signature?: string; delivered?: 'webhook' }
