import assert from 'node:assert/strict';
import test from 'node:test';
import { generateSync } from 'otplib';
import { isRecoveryCode, totpVerify } from '../src/twofactor.js';

test('verifies TOTP codes and rejects malformed input', () => {
  const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
  const code = generateSync({ secret });
  assert.match(code, /^\d{6}$/);
  assert.equal(totpVerify(code, secret), true);
  assert.equal(totpVerify('0000000', secret), false);
  assert.equal(totpVerify(code, ''), false);
});

test('recognizes the recovery code format', () => {
  assert.equal(isRecoveryCode('AB12-CD34'), true);
  assert.equal(isRecoveryCode('ab12-cd34'), true);
  assert.equal(isRecoveryCode('AB12-CD34-EF'), false);
  assert.equal(isRecoveryCode('123456'), false);
});
