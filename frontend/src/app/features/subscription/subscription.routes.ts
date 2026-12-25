import { Routes } from '@angular/router';

/** Routes owned by the Subscription feature (mounted at /subscription inside the authenticated shell). */
export const SUBSCRIPTION_ROUTES: Routes = [
  { path: '', pathMatch: 'full', title: 'Subscription | RankForge', loadComponent: () => import('./pages/plans/plans').then((m) => m.PlansPage) },
  { path: 'history', title: 'Payment history | RankForge', loadComponent: () => import('./pages/payment-history/payment-history').then((m) => m.PaymentHistoryPage) },
  { path: 'orders/:orderId', title: 'Your payment | RankForge', loadComponent: () => import('./pages/order-status/order-status').then((m) => m.OrderStatusPage) },
];
