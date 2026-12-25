import { config } from '../../../config.mjs';
import { requestError } from '../../../utils/http-error.mjs';
import { createRazorpayAdapter } from './razorpay.adapter.mjs';
import { fakeGateway } from './fake.adapter.mjs';

let razorpay = null;

/** Returns the configured payment provider, or throws a clear 503 when payments are not configured. */
export function getProvider() {
  if (config.paymentProvider === 'fake') return fakeGateway;
  if (config.paymentProvider === 'razorpay') {
    razorpay ??= createRazorpayAdapter({ keyId: config.razorpayKeyId, keySecret: config.razorpayKeySecret, webhookSecret: config.razorpayWebhookSecret });
    return razorpay;
  }
  throw requestError(503, 'PAYMENTS_NOT_CONFIGURED', 'Payments are not available right now.');
}
