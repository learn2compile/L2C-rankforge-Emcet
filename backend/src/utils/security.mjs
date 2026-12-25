import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from '../config.mjs';

const scrypt = promisify(scryptCallback);
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (value) => createHash('sha256').update(String(value)).digest('hex');
export const secretHash = (value) => sha256(`${config.oauthStateSecret || 'rankforge-development-pepper'}:${value}`);
export function safeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
// OWASP's minimum when Argon2id is not available: scrypt N=2^17, r=8, p=1. That is about 128 MiB per hash.
export const PASSWORD_PARAMS = Object.freeze({ N: 131072, r: 8, p: 1 });
const SCRYPT_MAXMEM = 256 * 1024 * 1024;
// Each hash holds ~128 MiB while it runs, so only a few may run at once. Others wait their turn instead of exhausting memory.
const MAX_CONCURRENT_HASHES = 3;
let running = 0;
const waiting = [];
async function withHashSlot(task) {
  if (running >= MAX_CONCURRENT_HASHES) await new Promise((resolve) => waiting.push(resolve));
  running += 1;
  try { return await task(); } finally { running -= 1; waiting.shift()?.(); }
}
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const { N, r, p } = PASSWORD_PARAMS;
  const derived = await withHashSlot(() => scrypt(password, salt, 64, { N, r, p, maxmem: SCRYPT_MAXMEM }));
  return `scrypt$${N}$${r}$${p}$${salt}$${Buffer.from(derived).toString('hex')}`;
}
export async function verifyPassword(password, stored) {
  try {
    const [algorithm, n, r, p, salt, digest] = String(stored).split('$');
    if (algorithm !== 'scrypt' || !salt || !digest) return false;
    const derived = await withHashSlot(() => scrypt(password, salt, 64, { N: Number(n), r: Number(r), p: Number(p), maxmem: SCRYPT_MAXMEM }));
    return safeEqual(Buffer.from(derived).toString('hex'), digest);
  } catch {
    return false;
  }
}
/** True when a stored hash was made with weaker settings than today's. Checked after a correct password, so it can be upgraded on the spot. */
export function passwordNeedsRehash(stored) {
  const [algorithm, n, r, p] = String(stored).split('$');
  return algorithm !== 'scrypt' || Number(n) < PASSWORD_PARAMS.N || Number(r) < PASSWORD_PARAMS.r || Number(p) < PASSWORD_PARAMS.p;
}
export function normalizeEmail(value) { return String(value || '').trim().toLowerCase(); }
export function normalizePhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) return `+${digits}`;
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]/.test(digits.slice(1))) return `+91${digits.slice(1)}`;
  return null;
}
export function publicUser(row) {
  return { id: row.id, name: row.name, email: row.email, phone: row.phone, emailVerified: Boolean(row.email_verified_at), phoneVerified: Boolean(row.phone_verified_at), createdAt: row.created_at };
}
