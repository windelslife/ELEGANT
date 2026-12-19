import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';

const PASSWORD_N = 16_384;
const PASSWORD_R = 8;
const PASSWORD_P = 1;
const PASSWORD_KEY_BYTES = 64;
const PASSWORD_MAX_MEMORY = 64 * 1024 * 1024;

export const ADMIN_SESSION_COOKIE = 'evfc_admin_session';
export const DONOR_SESSION_COOKIE = 'evfc_donor_session';
export const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
export const DONOR_SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const DONOR_LOGIN_TTL_MS = 15 * 60 * 1000;

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const derived = await deriveKey(password, salt);
  return `scrypt$${PASSWORD_N}$${PASSWORD_R}$${PASSWORD_P}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, encoded: string) {
  const [algorithm, n, r, p, saltHex, keyHex, extra] = encoded.split('$');
  if (extra !== undefined || algorithm !== 'scrypt' || n !== String(PASSWORD_N) || r !== String(PASSWORD_R) || p !== String(PASSWORD_P)) return false;
  if (!/^[0-9a-f]{32}$/i.test(saltHex || '') || !/^[0-9a-f]{128}$/i.test(keyHex || '')) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = await deriveKey(password, Buffer.from(saltHex, 'hex'));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function deriveKey(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, PASSWORD_KEY_BYTES, {
      N: PASSWORD_N,
      r: PASSWORD_R,
      p: PASSWORD_P,
      maxmem: PASSWORD_MAX_MEMORY,
    }, (error, derived) => {
      if (error) reject(error);
      else resolve(Buffer.from(derived));
    });
  });
}

export function createOpaqueToken() {
  return randomBytes(32).toString('base64url');
}

export function hashOpaqueToken(token: string) {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function readCookie(request: Request, cookieName: string) {
  const rawCookie = request.header('cookie');
  if (!rawCookie) return null;
  for (const part of rawCookie.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== cookieName) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

export function setSessionCookie(response: Response, cookieName: string, token: string, expiresAt: Date) {
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  response.append('Set-Cookie', `${cookieName}=${encodeURIComponent(token)}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`);
}

export function clearSessionCookie(response: Response, cookieName: string) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  response.append('Set-Cookie', `${cookieName}=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0${secure}`);
}

export function getPublicAppOrigin() {
  const value = process.env.APP_BASE_URL?.trim();
  if (!value) return null;
  try {
    const parsed = new URL(value);
    const developmentHost = ['localhost', '127.0.0.1'].includes(parsed.hostname);
    if (parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) return null;
    if (parsed.protocol !== 'https:' && !(process.env.NODE_ENV !== 'production' && parsed.protocol === 'http:' && developmentHost)) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function hasTrustedOrigin(request: Request) {
  const expectedOrigin = getPublicAppOrigin();
  const requestOrigin = request.header('origin');
  if (!expectedOrigin || !requestOrigin) return false;
  try {
    return new URL(requestOrigin).origin === expectedOrigin;
  } catch {
    return false;
  }
}

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

// TOTP secrets are encrypted at rest so a database dump alone never yields a usable
// second factor. MFA_ENCRYPTION_KEY is the durable production option; DATABASE_URL is
// the zero-configuration fallback for development deployments.
let mfaKeyCache: { source: string; key: Buffer } | null = null;

function mfaEncryptionKey(): Buffer {
  const source = process.env.MFA_ENCRYPTION_KEY?.trim() || process.env.DATABASE_URL?.trim();
  if (!source) throw new Error('MFA_ENCRYPTION_UNAVAILABLE');
  if (mfaKeyCache?.source === source) return mfaKeyCache.key;
  const key = scryptSync(source, 'evfc-mfa-secret-encryption-v1', 32);
  mfaKeyCache = { source, key };
  return key;
}

export function encryptMfaSecret(secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', mfaEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return `v1.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptMfaSecret(stored: string): string | null {
  const parts = stored.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', mfaEncryptionKey(), Buffer.from(parts[1], 'base64url'));
    decipher.setAuthTag(Buffer.from(parts[2], 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(parts[3], 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}
