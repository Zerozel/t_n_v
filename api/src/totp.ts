import { createHmac, createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto';

const key = () => Buffer.from(process.env.MFA_KEY ?? '', 'hex'); // a wrong length makes the cipher throw
export function seal(data: Buffer) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}
export function open(box: Buffer) {
  const d = createDecipheriv('aes-256-gcm', key(), box.subarray(0, 12), { authTagLength: 16 });
  d.setAuthTag(box.subarray(12, 28));
  return Buffer.concat([d.update(box.subarray(28)), d.final()]);
}
export function base32(b: Buffer) {
  const bits = [...b].map(x => x.toString(2).padStart(8, '0')).join('');
  return bits.match(/.{1,5}/g)!.map(c => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[parseInt(c.padEnd(5, '0'), 2)]).join('');
}
export function totp(k: Buffer, step: number) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', k).update(msg).digest();
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
// Returns the matched time step so the caller can refuse to accept it twice.
export function checkTotp(k: Buffer, code: string, now = Date.now()): number | null {
  const step = Math.floor(now / 30_000), got = Buffer.from(code);
  for (const d of [-1, 0, 1]) { const a = Buffer.from(totp(k, step + d)); if (a.length === got.length && timingSafeEqual(a, got)) return step + d; }
  return null;
}
