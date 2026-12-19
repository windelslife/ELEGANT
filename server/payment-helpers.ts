import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export function toMinorUnits(amount: number) {
  if (!Number.isFinite(amount) || amount <= 0) throw new RangeError('Amount must be a positive finite number.');
  const scaled = amount * 100;
  const rounded = Math.round(scaled);
  if (!Number.isSafeInteger(rounded) || Math.abs(scaled - rounded) > 1e-7) {
    throw new RangeError('Amount cannot be represented in minor currency units.');
  }
  return BigInt(rounded);
}

export function verifyPaystackSignature(rawBody: Buffer, signature: string | undefined, secret: string) {
  if (!signature || !/^[a-f0-9]{128}$/i.test(signature)) return false;
  const expected = createHmac('sha512', secret).update(rawBody).digest();
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export function sha256Hex(value: Buffer) {
  return createHash('sha256').update(value).digest('hex');
}
