import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';

export interface RazorpayOptions {
  key: string; order_id: string; name: string; description: string;
  prefill?: { name?: string; email?: string; contact?: string };
  theme?: { color: string };
  handler: (response: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => void;
  modal?: { ondismiss?: () => void; confirm_close?: boolean };
}
interface RazorpayInstance { open(): void; on(event: 'payment.failed', cb: (response: { error?: { description?: string } }) => void): void }
declare global { interface Window { Razorpay?: new (options: RazorpayOptions) => RazorpayInstance } }

const SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js';

/** Loads Razorpay's own checkout script on demand, in the browser only. Card and UPI details are typed into Razorpay's window, never into RankForge. */
@Injectable({ providedIn: 'root' })
export class RazorpayLoader {
  private readonly document = inject(DOCUMENT);
  private pending: Promise<void> | null = null;

  load(): Promise<void> {
    if (typeof window === 'undefined') return Promise.reject(new Error('Payments open only in the browser.'));
    if (window.Razorpay) return Promise.resolve();
    this.pending ??= new Promise<void>((resolve, reject) => {
      const script = this.document.createElement('script');
      script.src = SCRIPT_URL; script.async = true;
      script.onload = () => resolve();
      script.onerror = () => { script.remove(); this.pending = null; reject(new Error('The payment window could not load. Check your connection and try again.')); };
      this.document.head.appendChild(script);
    });
    return this.pending;
  }

  open(options: RazorpayOptions, onFailed: (message: string) => void): void {
    if (!window.Razorpay) throw new Error('The payment window is not ready.');
    const checkout = new window.Razorpay(options);
    checkout.on('payment.failed', (response) => onFailed(response.error?.description ?? 'The payment did not go through.'));
    checkout.open();
  }
}
