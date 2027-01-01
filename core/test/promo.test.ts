import { test } from 'node:test';
import assert from 'node:assert/strict';
import { balance, canMove, lodgeKey } from '../src/promo.ts';
test('reserved money is released only on failure or rejection', () => {
  assert.equal(balance(1000, [{ amount: 400, status: 'PROCESSING' }]), 600);
  assert.equal(balance(1000, [{ amount: 400, status: 'FAILED' }]), 1000);
});
test('finished withdrawals cannot change; same lodge gives same key', () => {
  assert.ok(!canMove('SUCCESSFUL', 'FAILED') && !canMove('PENDING', 'SUCCESSFUL'));
  assert.equal(lodgeKey('Peace Lodge', '12, Main St.'), lodgeKey('PEACE LODGE', '12 main st'));
});
