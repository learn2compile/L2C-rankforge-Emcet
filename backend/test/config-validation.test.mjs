import test from 'node:test';
import assert from 'node:assert/strict';
import { configProblems, config } from '../src/config.mjs';

const prod = {
  ...config, isProduction: true, exposeDevCodes: false, databaseUrl: 'postgres://x', databaseSsl: true,
  emailDeliveryUrl: 'https://mail.example.com/send', oauthStateSecret: 'a'.repeat(48), paymentProvider: 'razorpay',
  razorpayKeyId: 'rzp_live_abc123', razorpayKeySecret: 's', razorpayWebhookSecret: 'w',
  frontendUrl: 'https://app.example.com', allowedOrigins: ['https://app.example.com'], googleClientId: '',
  googleClientSecret: '', googleCallbackUrl: '', rateLimitStore: 'database'
};

test('a correct production configuration has no problems', () => assert.deepEqual(configProblems(prod), []));
test('production refuses localhost or http origins', () => {
  assert.ok(configProblems({ ...prod, frontendUrl: 'http://localhost:4200' }).some((p) => p.includes('FRONTEND_URL')));
  assert.ok(configProblems({ ...prod, allowedOrigins: ['https://app.example.com', 'http://localhost:4200'] }).some((p) => p.includes('ALLOWED_ORIGINS')));
});
test('production refuses dev codes, fake payments, test keys and memory rate limits', () => {
  const text = configProblems({ ...prod, exposeDevCodes: true, paymentProvider: 'fake', rateLimitStore: 'memory' }).join(' ');
  assert.match(text, /AUTH_EXPOSE_DEV_CODES/); assert.match(text, /fake payment/); assert.match(text, /RATE_LIMIT_STORE/);
  assert.ok(configProblems({ ...prod, razorpayKeyId: 'rzp_test_abc123' }).some((p) => p.includes('live Razorpay')));
});
test('live Razorpay keys are refused outside production', () => {
  assert.ok(configProblems({ ...config, isProduction: false, paymentProvider: 'razorpay', razorpayKeyId: 'rzp_live_x', razorpayKeySecret: 's', razorpayWebhookSecret: 'w' }).some((p) => p.includes('outside production')));
});
test('problem messages never contain secret values', () => {
  const text = configProblems({ ...prod, oauthStateSecret: 'short-secret-value', razorpayKeySecret: '' }).join(' ');
  assert.ok(!text.includes('short-secret-value'));
});
