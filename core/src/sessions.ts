import { randomBytes, randomUUID, createHash } from 'node:crypto';
export type Session = { userId: string; familyId: string; hash: string; expiresAt: number; revoked: boolean };
// In production the store is the sessions table and rotate() runs in one locked transaction.
export class Sessions {
  rows = new Map<string, Session>();
  ttlMs: number;
  constructor(ttlMs = 30 * 86_400_000) { this.ttlMs = ttlMs; }
  issue(userId: string, now: number, familyId: string = randomUUID()): string {
    const token = randomBytes(32).toString('base64url');
    const hash = sha(token);
    this.rows.set(hash, { userId, familyId, hash, expiresAt: now + this.ttlMs, revoked: false });
    return token;
  }
  rotate(token: string, now: number): string | null {
    const s = this.rows.get(sha(token));
    if (!s) return null;
    if (s.revoked) { this.revokeFamily(s.familyId); return null; } // reuse: assume theft
    if (s.expiresAt <= now) return null;
    s.revoked = true;
    return this.issue(s.userId, now, s.familyId);
  }
  revokeFamily(id: string) { for (const s of this.rows.values()) if (s.familyId === id) s.revoked = true; }
}
const sha = (t: string) => createHash('sha256').update(t).digest('hex');
