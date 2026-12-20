import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

// SMTP and IMAP credentials are encrypted at rest with AES-256-GCM so a database
// dump alone never yields a usable mailbox password. EMAIL_ENCRYPTION_KEY is the
// durable production option; DATABASE_URL is the zero-configuration fallback for
// development deployments (mirrors the MFA secret handling in auth-security.ts).

let keyCache: { source: string; key: Buffer } | null = null;

function mailEncryptionKey(): Buffer {
  const source = process.env.EMAIL_ENCRYPTION_KEY?.trim() || process.env.DATABASE_URL?.trim();
  if (!source) throw new Error('EMAIL_ENCRYPTION_UNAVAILABLE');
  if (keyCache?.source === source) return keyCache.key;
  const key = scryptSync(source, 'evfc-email-credential-encryption-v1', 32);
  keyCache = { source, key };
  return key;
}

export function encryptMailSecret(secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', mailEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return `v1.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptMailSecret(stored: string | null | undefined): string | null {
  if (!stored) return null;
  const parts = stored.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', mailEncryptionKey(), Buffer.from(parts[1], 'base64url'));
    decipher.setAuthTag(Buffer.from(parts[2], 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(parts[3], 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}
