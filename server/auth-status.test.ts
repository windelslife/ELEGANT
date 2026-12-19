import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { authRouter } from './auth-routes.js';
import { adminRouter } from './admin-routes.js';
import { adminContentRouter } from './content-routes.js';
import { donorRouter } from './donor-routes.js';
import { disconnectPrisma } from './db.js';

test('staff password sign-in is rejected until email delivery is configured', async () => {
  const envKeys = ['DATABASE_URL', 'APP_BASE_URL', 'SMTP_URL', 'EMAIL_FROM'] as const;
  const previous = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:65432/evfc_test';
  process.env.APP_BASE_URL = 'https://portal.example.org';
  delete process.env.SMTP_URL;
  delete process.env.EMAIL_FROM;

  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const status = await fetch(`${baseUrl}/api/auth/status`, { cache: 'no-store' });
    assert.equal(status.status, 200);
    assert.deepEqual(await status.json(), { staffLoginEnabled: false, donorLoginEnabled: false, reason: 'EMAIL_PROVIDER_NOT_CONFIGURED' });
    const response = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://portal.example.org' },
      body: JSON.stringify({ email: 'staff@example.org', password: 'a-secure-password-for-test-only' }),
    });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'ADMIN_AUTH_NOT_CONFIGURED', message: 'Staff sign-in requires the database, migrations, public app origin and email provider to be configured.' });

    const donorRequest = await fetch(`${baseUrl}/api/auth/donor/request-link`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://portal.example.org' },
      body: JSON.stringify({ email: 'donor@example.org' }),
    });
    assert.equal(donorRequest.status, 503);
    assert.deepEqual(await donorRequest.json(), { error: 'DONOR_SIGN_IN_NOT_CONFIGURED', message: 'Secure donor sign-in is not configured yet.' });

    const donorVerify = await fetch(`${baseUrl}/api/auth/donor/verify-link`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://portal.example.org' },
      body: JSON.stringify({ token: 'a'.repeat(43) }),
    });
    assert.equal(donorVerify.status, 503);
    assert.deepEqual(await donorVerify.json(), { error: 'DONOR_SIGN_IN_NOT_CONFIGURED', message: 'Secure donor sign-in is not configured yet.' });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await disconnectPrisma();
    for (const key of envKeys) {
      const value = previous[key];
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test('staff and donor sign-in stay disabled when deployment configuration is missing', async () => {
  const previousDatabaseUrl = process.env.DATABASE_URL;
  const previousAppUrl = process.env.APP_BASE_URL;
  const previousSmtpUrl = process.env.SMTP_URL;
  const previousEmailFrom = process.env.EMAIL_FROM;
  delete process.env.DATABASE_URL;
  delete process.env.APP_BASE_URL;
  delete process.env.SMTP_URL;
  delete process.env.EMAIL_FROM;

  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);
  app.use('/api/admin/content', adminContentRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/donor', donorRouter);
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const response = await fetch(`http://127.0.0.1:${address.port}/api/auth/status`, { cache: 'no-store' });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), {
      staffLoginEnabled: false,
      donorLoginEnabled: false,
      reason: 'DATABASE_OR_APP_ORIGIN_NOT_CONFIGURED',
    });
    const adminData = await fetch(`http://127.0.0.1:${address.port}/api/admin/overview`, { cache: 'no-store' });
    const donorData = await fetch(`http://127.0.0.1:${address.port}/api/donor/me`, { cache: 'no-store' });
    assert.equal(adminData.status, 503);
    assert.equal(donorData.status, 503);
    assert.deepEqual(await adminData.json(), { error: 'AUTH_SERVICE_UNAVAILABLE' });
    assert.deepEqual(await donorData.json(), { error: 'DONOR_SERVICE_UNAVAILABLE' });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = previousDatabaseUrl;
    if (previousAppUrl === undefined) delete process.env.APP_BASE_URL; else process.env.APP_BASE_URL = previousAppUrl;
    if (previousSmtpUrl === undefined) delete process.env.SMTP_URL; else process.env.SMTP_URL = previousSmtpUrl;
    if (previousEmailFrom === undefined) delete process.env.EMAIL_FROM; else process.env.EMAIL_FROM = previousEmailFrom;
  }
});
