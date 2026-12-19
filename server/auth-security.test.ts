import test from 'node:test';
import assert from 'node:assert/strict';
import type { Request } from 'express';
import { AdminRole } from '@prisma/client';
import { createOpaqueToken, getPublicAppOrigin, hashOpaqueToken, hashPassword, hasTrustedOrigin, normalizeEmail, readCookie, verifyPassword } from './auth-security.js';
import { isEmailDeliveryConfigured } from './email.js';
import { roleCan, rolePermissions } from './permissions.js';

function requestWithHeaders(headers: Record<string, string>): Request {
  return { header: (name: string) => headers[name.toLowerCase()] } as unknown as Request;
}

test('opaque session values are unguessable-format tokens and only SHA-256 digests are stored', () => {
  const token = createOpaqueToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.match(hashOpaqueToken(token), /^[a-f0-9]{64}$/);
  assert.equal(hashOpaqueToken(token), hashOpaqueToken(token));
  assert.notEqual(hashOpaqueToken(token), token);
});

test('scrypt password hashes verify the correct secret and reject another secret', async () => {
  const password = 'a-private-test-password-with-14-or-more-characters';
  const encoded = await hashPassword(password);
  assert.match(encoded, /^scrypt\$16384\$8\$1\$/);
  assert.equal(await verifyPassword(password, encoded), true);
  assert.equal(await verifyPassword('not-the-password', encoded), false);
  assert.equal(await verifyPassword(password, 'invalid-hash'), false);
});

test('cookie parser reads the selected cookie and tolerates malformed percent-encoding', () => {
  const request = requestWithHeaders({ cookie: 'other=value; evfc_admin_session=abc%2D123; trailing=1' });
  assert.equal(readCookie(request, 'evfc_admin_session'), 'abc-123');
  assert.equal(readCookie(request, 'missing'), null);
  assert.equal(readCookie(requestWithHeaders({ cookie: 'evfc_admin_session=%E0%A4%A' }), 'evfc_admin_session'), null);
});

test('write requests require the configured same-origin host', () => {
  const previous = process.env.APP_BASE_URL;
  process.env.APP_BASE_URL = 'https://portal.example.org';
  try {
    assert.equal(hasTrustedOrigin(requestWithHeaders({ origin: 'https://portal.example.org' })), true);
    assert.equal(hasTrustedOrigin(requestWithHeaders({ origin: 'https://attacker.example' })), false);
    assert.equal(hasTrustedOrigin(requestWithHeaders({})), false);
  } finally {
    if (previous === undefined) delete process.env.APP_BASE_URL;
    else process.env.APP_BASE_URL = previous;
  }
});

test('production public origins must be HTTPS', () => {
  const previousAppUrl = process.env.APP_BASE_URL;
  const previousEnvironment = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    process.env.APP_BASE_URL = 'http://portal.example.org';
    assert.equal(getPublicAppOrigin(), null);
    process.env.APP_BASE_URL = 'https://portal.example.org/path';
    assert.equal(getPublicAppOrigin(), null);
    process.env.APP_BASE_URL = 'https://user:secret@portal.example.org';
    assert.equal(getPublicAppOrigin(), null);
    process.env.APP_BASE_URL = 'https://portal.example.org';
    assert.equal(getPublicAppOrigin(), 'https://portal.example.org');
  } finally {
    if (previousAppUrl === undefined) delete process.env.APP_BASE_URL; else process.env.APP_BASE_URL = previousAppUrl;
    if (previousEnvironment === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousEnvironment;
  }
});

test('email readiness requires authenticated TLS SMTP and a valid sender address', () => {
  const previousSmtpUrl = process.env.SMTP_URL;
  const previousEmailFrom = process.env.EMAIL_FROM;
  try {
    process.env.SMTP_URL = 'smtp://mailer:secret@mail.example.org:25';
    process.env.EMAIL_FROM = 'EVFC <verified@example.org>';
    assert.equal(isEmailDeliveryConfigured(), false);
    process.env.SMTP_URL = 'smtps://mail.example.org:465';
    assert.equal(isEmailDeliveryConfigured(), false);
    process.env.SMTP_URL = 'smtps://mailer:secret@mail.example.org:465';
    assert.equal(isEmailDeliveryConfigured(), true);
    process.env.EMAIL_FROM = 'not-an-email-address';
    assert.equal(isEmailDeliveryConfigured(), false);
    process.env.EMAIL_FROM = 'EVFC <verified@example.org>';
    delete process.env.SMTP_URL;
    assert.equal(isEmailDeliveryConfigured(), false);
  } finally {
    if (previousSmtpUrl === undefined) delete process.env.SMTP_URL; else process.env.SMTP_URL = previousSmtpUrl;
    if (previousEmailFrom === undefined) delete process.env.EMAIL_FROM; else process.env.EMAIL_FROM = previousEmailFrom;
  }
});

test('email normalization is case-insensitive and trims surrounding whitespace', () => {
  assert.equal(normalizeEmail('  Person@Example.org '), 'person@example.org');
});

test('role capability matrix keeps team management exclusive to Super Admin', () => {
  assert.equal(roleCan(AdminRole.SUPER_ADMIN, 'team:manage'), true);
  for (const role of Object.values(AdminRole).filter((role) => role !== AdminRole.SUPER_ADMIN)) {
    assert.equal(roleCan(role, 'team:manage'), false, `${role} must not manage staff or settings`);
  }
  assert.equal(roleCan(AdminRole.CONTENT_EDITOR, 'content:manage'), true);
  assert.equal(roleCan(AdminRole.CONTENT_EDITOR, 'donations:read'), false);
  assert.equal(roleCan(AdminRole.FINANCE_OFFICER, 'donations:read'), true);
  assert.equal(roleCan(AdminRole.FINANCE_OFFICER, 'content:manage'), false);
  assert.equal(roleCan(AdminRole.VOLUNTEER_COORDINATOR, 'volunteers:manage'), true);
  assert.equal(roleCan(AdminRole.VOLUNTEER_COORDINATOR, 'team:manage'), false);
  assert.deepEqual(rolePermissions(AdminRole.SUPER_ADMIN).includes('audit:read'), true);
});
