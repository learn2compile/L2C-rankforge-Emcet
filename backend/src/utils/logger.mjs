// Structured JSON logging. One line per event, never any credentials.
const SENSITIVE = /pass(word)?|token|secret|otp|code|authorization|cookie|hash/i;

function clean(value, depth = 0) {
  if (value === null || typeof value !== 'object') return typeof value === 'string' ? value.slice(0, 500) : value;
  if (depth > 2) return '[object]';
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => clean(item, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, SENSITIVE.test(key) ? '[redacted]' : clean(item, depth + 1)]));
}

function write(level, event, fields = {}) {
  const line = JSON.stringify({ level, event, time: new Date().toISOString(), ...clean(fields) });
  (level === 'error' ? console.error : level === 'warn' ? console.warn : console.log)(line);
}

export const logger = {
  info: (event, fields) => write('info', event, fields),
  warn: (event, fields) => write('warn', event, fields),
  error: (event, fields) => write('error', event, fields),
};
