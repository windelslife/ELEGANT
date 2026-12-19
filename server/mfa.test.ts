import assert from 'node:assert/strict';
import test from 'node:test';
import { decryptMfaSecret, encryptMfaSecret } from './auth-security.js';
import { base32Decode, base32Encode, generateTotpSecret, hotp, otpauthUri, totpAt, verifyTotp } from './totp.js';

test('base32 encoding round-trips arbitrary bytes', () => {
  const samples = [Buffer.from([]), Buffer.from([0]), Buffer.from([255]), Buffer.from('EVFC two-factor'), Buffer.from([1, 2, 3, 4, 5, 6, 7])];
  for (const sample of samples) {
    assert.deepEqual(base32Decode(base32Encode(sample)), sample);
  }
  assert.equal(base32Decode('JBSWY3DPEHPK3PXP').length, 10);
});

test('produces 160-bit base32 TOTP secrets', () => {
  const secret = generateTotpSecret();
  assert.match(secret, /^[A-Z2-7]{32}$/);
  assert.equal(base32Decode(secret).length, 20);
  assert.notEqual(generateTotpSecret(), secret);
});

test('HOTP matches the RFC 6238 SHA-1 test vectors', () => {
  const key = Buffer.from('12345678901234567890', 'ascii');
  assert.equal(hotp(key, 1n, 8), '94287082');
  assert.equal(hotp(key, 37037036n, 8), '07081804');
  assert.equal(hotp(key, 37037037n, 8), '14050471');
});

test('verifies codes across a small clock-drift window only', () => {
  const secret = generateTotpSecret();
  const now = Date.UTC(2026, 5, 1, 12, 0, 0);
  const current = totpAt(secret, now);
  assert.equal(verifyTotp(secret, current, 1, now), true);
  assert.equal(verifyTotp(secret, totpAt(secret, now - 30_000), 1, now), true, 'previous step accepted for drift');
  assert.equal(verifyTotp(secret, totpAt(secret, now + 30_000), 1, now), true, 'next step accepted for drift');
  assert.equal(verifyTotp(secret, totpAt(secret, now - 90_000), 1, now), false, 'stale codes rejected');
  const wrongCode = current === '000000' ? '111111' : '000000';
  assert.equal(verifyTotp(secret, wrongCode, 1, now), false, 'wrong codes rejected');
  assert.equal(verifyTotp(secret, '12345', 1, now), false, 'malformed codes rejected');
  assert.equal(verifyTotp('not-base3!', current, 1, now), false, 'invalid secrets rejected');
});

test('builds an authenticator otpauth URI with the account and issuer', () => {
  const uri = otpauthUri('JBSWY3DPEHPK3PXP', 'staff@example.com');
  assert.ok(uri.startsWith('otpauth://totp/EVFC:staff%40example.com?'));
  assert.ok(uri.includes('secret=JBSWY3DPEHPK3PXP'));
  assert.ok(uri.includes('issuer=EVFC'));
  assert.ok(uri.includes('period=30'));
});

test('encrypts MFA secrets at rest and authenticates tampering', () => {
  process.env.MFA_ENCRYPTION_KEY = 'test-only-encryption-key';
  const secret = generateTotpSecret();
  const stored = encryptMfaSecret(secret);
  assert.notEqual(stored, secret);
  assert.ok(!stored.includes(secret), 'ciphertext never contains the plaintext secret');
  assert.equal(decryptMfaSecret(stored), secret);
  assert.equal(decryptMfaSecret('v2.garbage.garbage.garbage'), null, 'unknown format rejected');
  const parts = stored.split('.');
  const tampered = `${parts[0]}.${parts[1]}.${parts[2]}.${Buffer.from('tampered').toString('base64url')}`;
  assert.equal(decryptMfaSecret(tampered), null, 'modified ciphertext rejected by the auth tag');
});
