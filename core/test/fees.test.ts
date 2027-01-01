import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quote } from '../src/fees.ts';
const f = { chargeFlat: 1000, chargeBps: 200, agentFlat: 0, agentBps: 500, shareBps: 2000 };
test('Nexa earns with or without an agent', () => {
  assert.equal(quote(100_000, f, false).nexaEarns, 3000);
  const q = quote(100_000, f, true);
  assert.deepEqual([q.total, q.nexaEarns, q.agentEarns], [108_000, 4000, 4000]);
});
