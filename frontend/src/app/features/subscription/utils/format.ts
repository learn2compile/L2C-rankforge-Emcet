/** Paise to a display price. Display only: the amount charged is always the one the server stored on the order. */
export function formatMoney(amountMinor: number, currency = 'INR'): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: amountMinor % 100 === 0 ? 0 : 2 }).format(amountMinor / 100);
}
export function formatDate(iso: string | null | undefined): string {
  return iso ? new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso)) : '';
}
export function formatDuration(days: number): string {
  if (days % 365 === 0) return days === 365 ? '1 year' : `${days / 365} years`;
  if (days % 30 === 0 && days >= 30) return days === 30 ? '1 month' : `${days / 30} months`;
  return `${days} days`;
}
const LABELS: Record<string, string> = { PREMIUM_MOCK_TESTS: 'Full-length mock tests', PREMIUM_ANALYTICS: 'Performance analytics', PREMIUM_REVISION: 'Smart revision' };
export const entitlementLabel = (code: string) => LABELS[code] ?? code.replace(/^PREMIUM_/, '').replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());
