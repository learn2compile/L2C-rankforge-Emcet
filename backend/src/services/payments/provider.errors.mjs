// Errors raised by payment-provider adapters. Callers decide what is safe to retry.
export class ProviderUnavailableError extends Error {
  constructor(message = 'The payment provider could not be reached.') { super(message); this.name = 'ProviderUnavailableError'; this.code = 'PROVIDER_UNAVAILABLE'; this.retryable = true; }
}
export class ProviderRejectedError extends Error {
  constructor(code = 'PROVIDER_REJECTED') { super('The payment provider rejected the request.'); this.name = 'ProviderRejectedError'; this.code = code; this.retryable = false; }
}
export class ProviderNotFoundError extends Error {
  constructor() { super('The payment provider has no such record.'); this.name = 'ProviderNotFoundError'; this.code = 'PROVIDER_NOT_FOUND'; this.retryable = false; }
}
