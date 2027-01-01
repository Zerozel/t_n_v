import { test } from 'node:test';
import assert from 'node:assert/strict';
import { totp } from '../../api/src/totp.ts';
test('TOTP matches RFC 6238', () => assert.equal(totp(Buffer.from('12345678901234567890'), 1), '287082'));
