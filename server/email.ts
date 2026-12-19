import nodemailer from 'nodemailer';
import { z } from 'zod';

function hasValidSender(value: string) {
  const trimmed = value.trim();
  if (!trimmed || /[\r\n]/.test(trimmed)) return false;
  const match = trimmed.match(/^[^<>]*<([^<>]+)>$/);
  if ((trimmed.includes('<') || trimmed.includes('>')) && !match) return false;
  const mailbox = match ? match[1].trim() : trimmed;
  return z.string().email().safeParse(mailbox).success;
}

export function isEmailDeliveryConfigured() {
  const smtpUrl = process.env.SMTP_URL?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!smtpUrl || !from || !hasValidSender(from)) return false;
  try {
    const parsed = new URL(smtpUrl);
    return parsed.protocol === 'smtps:' && Boolean(parsed.hostname && parsed.username && parsed.password);
  } catch {
    return false;
  }
}

export async function sendDonorSignInLink(email: string, signInUrl: string) {
  const smtpUrl = process.env.SMTP_URL?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!smtpUrl || !from || !isEmailDeliveryConfigured()) throw new Error('EMAIL_DELIVERY_NOT_CONFIGURED');

  const transport = nodemailer.createTransport(smtpUrl);
  try {
    await transport.sendMail({
      from,
      to: email,
      subject: 'Your secure EVFC donor sign-in link',
      text: `Use this one-time link to sign in to your EVFC donor dashboard. It expires in 15 minutes and can only be used once.\n\n${signInUrl}\n\nIf you did not request this link, you can ignore this email.`,
      html: `<p>Use this one-time link to sign in to your EVFC donor dashboard.</p><p>It expires in 15 minutes and can only be used once.</p><p><a href="${signInUrl}">Continue to your donor dashboard</a></p><p>If you did not request this link, you can ignore this email.</p>`,
    });
  } finally {
    transport.close();
  }
}
