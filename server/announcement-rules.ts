import { z } from 'zod';

export const announcementBarColors = ['forest', 'gold', 'ivory', 'white'] as const;

export const announcementColorHex: Record<(typeof announcementBarColors)[number], string> = {
  forest: '#123C2E',
  gold: '#D6B56D',
  ivory: '#F8F5EE',
  white: '#FFFFFF',
};

export const announcementTextColors = ['ivory', 'white', 'forest', 'gold'] as const;

function ctaLinkAllowed(value: string): boolean {
  if (value.startsWith('/') && !value.startsWith('//')) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

export const announcementBarSchema = z.object({
  enabled: z.boolean(),
  label: z.string().trim().min(2).max(60),
  messages: z.array(z.string().trim().min(2).max(160)).min(1).max(40),
  textColor: z.enum(announcementTextColors),
  backgroundColor: z.enum(announcementBarColors),
  direction: z.enum(['left', 'right']),
  durationSeconds: z.number().int().min(12).max(180),
  heightPx: z.number().int().min(32).max(56),
  ctaEnabled: z.boolean(),
  ctaText: z.string().trim().max(40),
  ctaLink: z.string().trim().max(300),
  startsAt: z.string().datetime().nullable(),
  endsAt: z.string().datetime().nullable(),
}).strict().superRefine((value, context) => {
  if (value.textColor === value.backgroundColor) {
    context.addIssue({ code: 'custom', path: ['textColor'], message: 'Text and background colors must be different brand colors.' });
  }
  if (value.ctaEnabled && !value.ctaText.trim()) {
    context.addIssue({ code: 'custom', path: ['ctaText'], message: 'CTA text is required when the CTA is enabled.' });
  }
  if (value.ctaEnabled && !ctaLinkAllowed(value.ctaLink)) {
    context.addIssue({ code: 'custom', path: ['ctaLink'], message: 'CTA link must be a site path like /donate or an https URL.' });
  }
  if (value.startsAt && value.endsAt && new Date(value.startsAt).getTime() >= new Date(value.endsAt).getTime()) {
    context.addIssue({ code: 'custom', path: ['endsAt'], message: 'The end date must be after the start date.' });
  }
});

export type AnnouncementBarConfig = z.infer<typeof announcementBarSchema>;

export const defaultAnnouncementMessages = [
  'Humanity Begins with Compassion.',
  'Together, We Can Bring Hope to Those in Need.',
  'Every Act of Kindness Can Change a Life.',
  'Be the Reason Someone Believes in a Better Tomorrow.',
  'Give Hope. Restore Dignity. Transform Lives.',
  'Together, We Make a Difference.',
  'Your Kindness Can Create a Brighter Future.',
  'Help Today. Inspire Tomorrow.',
  'A World of Compassion Begins with Us.',
];

export function defaultAnnouncementBar(): AnnouncementBarConfig {
  return {
    enabled: true,
    label: 'HUMANITY • COMPASSION • HOPE',
    messages: [...defaultAnnouncementMessages],
    textColor: 'ivory',
    backgroundColor: 'forest',
    direction: 'left',
    durationSeconds: 42,
    heightPx: 36,
    ctaEnabled: true,
    ctaText: 'Make a Difference',
    ctaLink: '/donate',
    startsAt: null,
    endsAt: null,
  };
}

export function announcementBarEffectiveEnabled(config: AnnouncementBarConfig, now = new Date()): boolean {
  if (!config.enabled) return false;
  if (config.startsAt && now.getTime() < new Date(config.startsAt).getTime()) return false;
  if (config.endsAt && now.getTime() >= new Date(config.endsAt).getTime()) return false;
  return true;
}

/** Decode a stored SiteSetting value into a validated config; invalid or missing values fall back to the shipped default. */
export function resolveAnnouncementBar(raw: unknown, now = new Date()): { config: AnnouncementBarConfig; effectiveEnabled: boolean } {
  const parsed = announcementBarSchema.safeParse(raw);
  const config = parsed.success ? parsed.data : defaultAnnouncementBar();
  return { config, effectiveEnabled: announcementBarEffectiveEnabled(config, now) };
}
