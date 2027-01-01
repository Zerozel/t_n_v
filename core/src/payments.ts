import { createHmac, timingSafeEqual } from 'node:crypto';
// Paystack signs the raw request body with HMAC SHA-512 of the secret key.
export function validSignature(raw: string | Buffer, signature: string, secret: string): boolean {
  if (!secret) return false;
  const want = Buffer.from(createHmac('sha512', secret).update(raw).digest('hex'));
  const got = Buffer.from(signature);
  return want.length === got.length && timingSafeEqual(want, got);
}
export type Intent = { amount: number; currency: 'NGN'; status: 'PENDING'|'SUCCEEDED'|'FAILED'|'EXCEPTION' };
export type Hold = { status: 'HELD'|'CONFIRMED'|'EXPIRED'|'CANCELLED'|'EXCEPTION'; expiresAt: number };
export const HOLD_MS = 30 * 60_000; // temporary default, make configurable
// `verified` must come from the provider's verify API, never from the client.
export function settle(i: Intent, h: Hold, verified: { ok: boolean; amount: number; currency: string; paidAt: number }) {
  if (i.status !== 'PENDING') return { intent: i, hold: h }; // duplicate: no effect
  if (!verified.ok) return { intent: { ...i, status: 'FAILED' as const }, hold: h };
  const good = verified.amount === i.amount && verified.currency === i.currency && h.status === 'HELD' && verified.paidAt <= h.expiresAt;
  // Money received but not allocatable is kept and flagged for reconciliation.
  return good
    ? { intent: { ...i, status: 'SUCCEEDED' as const }, hold: { ...h, status: 'CONFIRMED' as const } }
    : { intent: { ...i, status: 'EXCEPTION' as const }, hold: { ...h, status: 'EXCEPTION' as const } };
}
