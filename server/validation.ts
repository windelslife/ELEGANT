import { z } from 'zod';
import { supportedCurrencyCodes } from './env.js';

export const donationRequestSchema = z.object({
  amount: z.number().finite().positive().max(10_000_000),
  currency: z.enum(supportedCurrencyCodes),
  frequency: z.enum(['once', 'monthly']),
  designation: z.enum(['general', 'education', 'health', 'community']),
  donor: z.object({
    email: z.string().trim().email().max(254),
    name: z.string().trim().max(160).optional(),
    phone: z.string().trim().max(32).optional(),
    anonymous: z.boolean(),
  }).strict().superRefine((donor, context) => {
    if (!donor.anonymous && !donor.name?.trim()) {
      context.addIssue({ code: 'custom', path: ['name'], message: 'A donor name is required unless the gift is anonymous.' });
    }
  }),
}).strict();

export type DonationRequest = z.infer<typeof donationRequestSchema>;
