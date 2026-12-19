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

/**
 * A subscription's first payment is reported both by the activation event and by the
 * provider's payment-sale/invoice events within a short window of the original
 * confirmation. Renewal bookkeeping must ignore that first window so the opening gift is
 * never recorded twice; later renewals fall outside it and are recorded.
 */
export function isInitialSubscriptionPayment(
  confirmedAt: Date | null | undefined,
  eventTimeMs: number,
  nowMs = Date.now(),
  windowMs = 10 * 60 * 1000,
): boolean {
  if (!confirmedAt) return true;
  const time = Number.isFinite(eventTimeMs) ? eventTimeMs : nowMs;
  return time - confirmedAt.getTime() < windowMs;
}
