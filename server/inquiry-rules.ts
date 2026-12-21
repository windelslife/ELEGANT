import { z } from 'zod';

const consentSchema = z.boolean().refine((value) => value === true, { message: 'Consent is required before submitting.' });
const honeypotSchema = z.string().trim().max(200).optional();
const emailSchema = z.string().trim().email().max(254);

export const contactInquirySchema = z.object({
  fullName: z.string().trim().min(2).max(160),
  email: emailSchema,
  topic: z.string().trim().min(2).max(100),
  message: z.string().trim().min(10).max(5000),
  consent: consentSchema,
  website: honeypotSchema,
}).strict();

export const volunteerInquirySchema = z.object({
  fullName: z.string().trim().min(2).max(160),
  email: emailSchema,
  phone: z.string().trim().max(32).regex(/^[+0-9()\-.\s]*$/, 'Enter a valid phone number.').optional().or(z.literal('')),
  location: z.string().trim().min(2).max(160),
  country: z.string().trim().min(2).max(100),
  interestArea: z.enum(['Community Outreach', 'Education Support', 'Healthcare Support', 'Humanitarian Relief', 'Fundraising', 'Digital and Technology', 'Communications', 'Administration', 'Youth Development']),
  skills: z.string().trim().min(2).max(4000),
  experience: z.string().trim().max(4000).optional().or(z.literal('')),
  motivation: z.string().trim().min(10).max(4000),
  availability: z.string().trim().min(2).max(160),
  consent: consentSchema,
  website: honeypotSchema,
}).strict();

export const partnershipInquirySchema = z.object({
  organization: z.string().trim().min(2).max(180),
  contactName: z.string().trim().min(2).max(160),
  email: emailSchema,
  partnershipType: z.string().trim().min(2).max(100),
  message: z.string().trim().min(10).max(5000),
  consent: consentSchema,
  website: honeypotSchema,
}).strict();

export const newsletterSubscriptionSchema = z.object({
  email: emailSchema,
  consent: consentSchema,
  website: honeypotSchema,
  source: z.enum(['footer_form', 'site_banner', 'admin_manual', 'import']).optional(),
  consentText: z.string().trim().max(400).optional(),
}).strict();

export type ContactInquiryInput = z.infer<typeof contactInquirySchema>;
export type VolunteerInquiryInput = z.infer<typeof volunteerInquirySchema>;
export type PartnershipInquiryInput = z.infer<typeof partnershipInquirySchema>;
export type NewsletterSubscriptionInput = z.infer<typeof newsletterSubscriptionSchema>;

/** Hidden honeypot field: bots that fill it are silently accepted without storing anything. */
export function honeypotTripped(value: string | null | undefined) {
  return Boolean(value && value.trim().length > 0);
}

/** One generic response shape for every intake so submissions cannot be probed. */
export const inquiryAcceptedResponse = { accepted: true } as const;
