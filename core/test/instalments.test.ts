import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyInstalment, DEADLINE_MS } from '../src/instalments.ts';
const p = { status: 'PAYING', price: 100, paid: 0, deadline: null };
test('deadline starts at first payment; full amount confirms', () => {
  const a = applyInstalment(p, 40, 5, false);
  assert.equal(a.deadline, 5 + DEADLINE_MS);
  assert.equal(applyInstalment(a, 60, 10, false).status, 'CONFIRMED');
  assert.equal(applyInstalment(a, 60, a.deadline! + 1, false).status, 'LAPSED');
});
test('part-payer loses a taken room but the money is still counted', () => {
  const r = applyInstalment(p, 40, 5, true);
  assert.deepEqual([r.status, r.paid, r.flagged], ['DISPLACED', 40, true]);
});
