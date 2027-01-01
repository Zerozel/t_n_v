import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { can, type Actor } from '../src/access.ts';
import { Sessions } from '../src/sessions.ts';
import { transition } from '../src/occupancy.ts';
import { validSignature, settle, type Intent, type Hold } from '../src/payments.ts';
const student: Actor = { id: 's1', roles: ['STUDENT'] };
const admin: Actor = { id: 'a1', roles: ['ADMIN'], mfa: true };
test('AT02 students and landlords see only their own records', () => {
  assert.ok(can(student, 'tenancy.read', { studentId: 's1' }));
  assert.ok(!can(student, 'tenancy.read', { studentId: 's2' }));
  assert.ok(!can({ id: 'l1', roles: ['LANDLORD'] }, 'property.edit', { landlordId: 'l2' }));
});
test('privileged actions need MFA and the right role', () => {
  assert.ok(!can({ ...admin, mfa: false }, 'claim.confirm'));
  assert.ok(!can(admin, 'refund.approve'));
});
test('refresh token reuse revokes the family', () => {
  const s = new Sessions();
  const first = s.issue('u', 0);
  const second = s.rotate(first, 1)!;
  assert.ok(second);
  assert.equal(s.rotate(first, 2), null);
  assert.equal(s.rotate(second, 3), null);
});
test('claims need an independent verifier', () => {
  const c = { status: 'PENDING_VERIFICATION' as const, recordedBy: 'a1', studentId: 's1' };
  assert.throws(() => transition(c, 'CONFIRMED', admin));
  assert.equal(transition(c, 'CONFIRMED', { ...admin, id: 'a2' }).status, 'CONFIRMED');
  assert.throws(() => transition(c, 'REJECTED_WITH_REASON', { ...admin, id: 'a2' }));
});
test('forged or altered webhook is rejected', () => {
  const sig = createHmac('sha512', 'k').update('{"a":1}').digest('hex');
  assert.ok(validSignature('{"a":1}', sig, 'k'));
  assert.ok(!validSignature('{"a":2}', sig, 'k'));
});
test('duplicate, underpaid and late payments', () => {
  const i: Intent = { amount: 100, currency: 'NGN', status: 'PENDING' };
  const h: Hold = { status: 'HELD', expiresAt: 10 };
  const v = { ok: true, amount: 100, currency: 'NGN', paidAt: 5 };
  const done = settle(i, h, v);
  assert.equal(done.hold.status, 'CONFIRMED');
  assert.deepEqual(settle(done.intent, done.hold, v), done);
  assert.equal(settle(i, h, { ...v, amount: 99 }).intent.status, 'EXCEPTION');
  assert.equal(settle(i, h, { ...v, paidAt: 11 }).intent.status, 'EXCEPTION');
});
