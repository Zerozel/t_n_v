import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shouldSplit } from '../src/split.ts';
test('a part payment never reaches the landlord', () => {
  assert.equal(shouldSplit('PAYING', 50, 100, 'ACCT'), false);
  assert.equal(shouldSplit('PAYING', 100, 100, 'ACCT'), false);
  assert.equal(shouldSplit('HELD', 50, 100, 'ACCT'), false);
  assert.equal(shouldSplit('HELD', 100, 100, 'ACCT'), true);
});
