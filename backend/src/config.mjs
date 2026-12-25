const csv = (value = '') => value.split(',').map((item) => item.trim()).filter(Boolean);

export const config = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number.parseInt(process.env.PORT || '4000', 10),
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:4200',
  allowedOrigins: csv(process.env.ALLOWED_ORIGINS || 'http://localhost:4200,http://127.0.0.1:4200'),
  databaseUrl: process.env.DATABASE_URL || '',
  databaseSsl: process.env.DATABASE_SSL === 'true',
  sessionTtlDays: Math.max(1, Math.min(30, Number.parseInt(process.env.SESSION_TTL_DAYS || '7', 10))),
  cookieDomain: process.env.COOKIE_DOMAIN || undefined,
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  googleCallbackUrl: process.env.GOOGLE_CALLBACK_URL || 'http://localhost:4000/api/v1/auth/google/callback',
  emailDeliveryUrl: process.env.EMAIL_DELIVERY_URL || '',
  emailDeliveryToken: process.env.EMAIL_DELIVERY_TOKEN || '',
  smsDeliveryUrl: process.env.SMS_DELIVERY_URL || '',
  smsDeliveryToken: process.env.SMS_DELIVERY_TOKEN || '',
  exposeDevCodes: process.env.AUTH_EXPOSE_DEV_CODES === 'true',
  oauthStateSecret: process.env.OAUTH_STATE_SECRET || '',
  isProduction: (process.env.NODE_ENV || 'development') === 'production',
  // Payments. The "fake" provider is a built-in simulator for development and tests. It can never run in production.
  razorpayKeyId: process.env.RAZORPAY_KEY_ID || '',
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET || '',
  razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || '',
  // Where rate-limit counters live. Production uses the database so every server instance shares one count; development and tests use memory.
  rateLimitStore: process.env.RATE_LIMIT_STORE || ((process.env.NODE_ENV || 'development') === 'production' ? 'database' : 'memory'),
  paymentOrderWindowHours: Math.max(1, Math.min(72, Number.parseInt(process.env.PAYMENT_ORDER_WINDOW_HOURS || '24', 10))),
};
const hasRazorpayKeys = Boolean(config.razorpayKeyId && config.razorpayKeySecret);
config.paymentProvider = process.env.PAYMENT_PROVIDER || (hasRazorpayKeys ? 'razorpay' : (config.isProduction ? 'none' : 'fake'));


const isLocalUrl = (value) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:|\/|$)/i.test(String(value));

/**
 * Returns a list of configuration mistakes. Production refuses to start if the list is not empty, so a bad deployment fails
 * at boot with a clear message instead of failing later in front of students. Messages never include secret values.
 */
export function configProblems(c = config) {
  const problems = [];
  if (!['razorpay', 'fake', 'none'].includes(c.paymentProvider)) problems.push('PAYMENT_PROVIDER must be razorpay, fake or none.');
  if (!['database', 'memory'].includes(c.rateLimitStore)) problems.push('RATE_LIMIT_STORE must be database or memory.');
  if (c.paymentProvider === 'razorpay') {
    if (!c.razorpayKeyId || !c.razorpayKeySecret || !c.razorpayWebhookSecret) problems.push('RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET are all required when PAYMENT_PROVIDER=razorpay.');
    // Test keys must never run in production, and live keys must never run in development.
    if (c.isProduction && !c.razorpayKeyId.startsWith('rzp_live_')) problems.push('Production requires live Razorpay keys (rzp_live_...).');
    if (!c.isProduction && c.razorpayKeyId.startsWith('rzp_live_')) problems.push('Live Razorpay keys are refused outside production. Use rzp_test_ keys.');
  }
  if (!c.isProduction) return problems;
  if (c.exposeDevCodes) problems.push('AUTH_EXPOSE_DEV_CODES must be false in production.');
  if (!c.databaseUrl || !c.databaseSsl) problems.push('DATABASE_URL and DATABASE_SSL=true are required in production.');
  if (!c.emailDeliveryUrl) problems.push('EMAIL_DELIVERY_URL must be configured in production for verification and password recovery.');
  if (c.oauthStateSecret.length < 32 || c.oauthStateSecret.includes('replace-this')) problems.push('OAUTH_STATE_SECRET must be replaced with a strong random secret (32+ characters) in production.');
  if (c.paymentProvider === 'fake') problems.push('The fake payment provider cannot be used in production.');
  if (!c.frontendUrl.startsWith('https://') || isLocalUrl(c.frontendUrl)) problems.push('FRONTEND_URL must be the public https address of the app in production.');
  if (!c.allowedOrigins.length || c.allowedOrigins.some((o) => !o.startsWith('https://') || isLocalUrl(o))) problems.push('ALLOWED_ORIGINS must list only public https origins in production (no localhost, no http).');
  if (c.googleClientId && (!c.googleClientSecret || !c.googleCallbackUrl.startsWith('https://') || isLocalUrl(c.googleCallbackUrl))) problems.push('GOOGLE_CLIENT_SECRET and an https GOOGLE_CALLBACK_URL are required when GOOGLE_CLIENT_ID is set in production.');
  if (c.rateLimitStore !== 'database') problems.push('Production must use RATE_LIMIT_STORE=database so limits hold across instances.');
  return problems;
}

const problems = configProblems(config);
if (problems.length) throw new Error(`Invalid configuration:\n- ${problems.join('\n- ')}`);
