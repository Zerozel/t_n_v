import { test } from 'node:test';
import assert from 'node:assert/strict';
import { options } from '../src/requests.ts';
test('only the right side can move a service request', () => {
  assert.ok(options('REQUESTED', 'provider').includes('ACCEPTED'));
  assert.ok(!options('REQUESTED', 'requester').includes('ACCEPTED'));
  assert.deepEqual(options('CANCELLED', 'provider'), []);
});
