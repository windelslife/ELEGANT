export const announcementBarColors = ['forest', 'gold', 'ivory', 'white'] as const;
export type AnnouncementBarColor = (typeof announcementBarColors)[number];

export const announcementColorHex: Record<AnnouncementBarColor, string> = {
  forest: '#123C2E',
  gold: '#D6B56D',
  ivory: '#F8F5EE',
  white: '#FFFFFF',
};

export const announcementColorLabels: Record<AnnouncementBarColor, string> = {
  forest: 'Forest Green',
  gold: 'Champagne Gold',
  ivory: 'Ivory',
  white: 'White',
};

export type AnnouncementBarConfig = {
  enabled: boolean;
  label: string;
  messages: string[];
  textColor: AnnouncementBarColor | string;
  backgroundColor: AnnouncementBarColor | string;
  direction: 'left' | 'right';
  durationSeconds: number;
  heightPx: number;
  ctaEnabled: boolean;
  ctaText: string;
  ctaLink: string;
  startsAt: string | null;
  endsAt: string | null;
  effectiveEnabled?: boolean;
};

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

export const defaultAnnouncementBar: AnnouncementBarConfig = {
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

export function resolveAnnouncementHex(value: string | undefined, fallback: string): string {
  if (value && value in announcementColorHex) {
    return announcementColorHex[value as AnnouncementBarColor];
  }
  return fallback;
}

export function isSafeAnnouncementLink(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function isExternalAnnouncementLink(value: string): boolean {
  const trimmed = value.trim();
  return /^https:\/\//i.test(trimmed);
}

export function getAnnouncementBarTheme(config: Pick<AnnouncementBarConfig, 'backgroundColor' | 'textColor' | 'durationSeconds' | 'heightPx' | 'direction'>): Record<string, string> {
  const bgKey = config.backgroundColor in announcementColorHex ? (config.backgroundColor as AnnouncementBarColor) : 'forest';
  const fgKey = config.textColor in announcementColorHex ? (config.textColor as AnnouncementBarColor) : 'ivory';
  const bg = announcementColorHex[bgKey];
  const fg = announcementColorHex[fgKey];

  let accent = '#D6B56D';
  let star = '#D6B56D';
  let border = 'rgba(214, 181, 109, 0.36)';
  let ctaBg = 'rgba(214, 181, 109, 0.16)';
  let ctaBgHover = 'rgba(214, 181, 109, 0.3)';
  let ctaFg = '#E6CA88';

  if (bgKey === 'ivory' || bgKey === 'white') {
    accent = '#123C2E';
    star = '#B38C3B';
    border = 'rgba(18, 60, 46, 0.18)';
    ctaBg = 'rgba(18, 60, 46, 0.08)';
    ctaBgHover = 'rgba(18, 60, 46, 0.16)';
    ctaFg = '#123C2E';
  } else if (bgKey === 'gold') {
    accent = '#123C2E';
    star = fgKey === 'ivory' || fgKey === 'white' ? '#F8F5EE' : '#123C2E';
    border = 'rgba(18, 60, 46, 0.24)';
    ctaBg = 'rgba(18, 60, 46, 0.12)';
    ctaBgHover = 'rgba(18, 60, 46, 0.22)';
    ctaFg = '#123C2E';
  }

  return {
    '--ab-bg': bg,
    '--ab-fg': fg,
    '--ab-accent': accent,
    '--ab-star': star,
    '--ab-border': border,
    '--ab-cta-bg': ctaBg,
    '--ab-cta-bg-hover': ctaBgHover,
    '--ab-cta-fg': ctaFg,
    '--ab-duration': `${Math.max(12, Math.min(180, Math.round(config.durationSeconds || 42)))}s`,
    '--ab-height': `${Math.max(32, Math.min(56, Math.round(config.heightPx || 36)))}px`,
  };
}

export function validateAnnouncementBar(config: AnnouncementBarConfig): string | null {
  if (config.label.trim().length < 2) {
    return 'Intro label must be at least 2 characters long.';
  }
  const cleanMessages = config.messages.map((item) => item.trim()).filter(Boolean);
  if (cleanMessages.length === 0) {
    return 'Add at least one announcement message.';
  }
  if (cleanMessages.some((item) => item.length < 2)) {
    return 'Every announcement message must be at least 2 characters long.';
  }
  if (config.textColor === config.backgroundColor) {
    return 'Text and background colors must be different brand colors.';
  }
  if (!Number.isInteger(config.durationSeconds) || config.durationSeconds < 12 || config.durationSeconds > 180) {
    return 'Animation loop speed must be a whole number between 12 and 180 seconds.';
  }
  if (!Number.isInteger(config.heightPx) || config.heightPx < 32 || config.heightPx > 56) {
    return 'Bar height must be a whole number between 32 and 56 pixels.';
  }
  if (config.ctaEnabled && !config.ctaText.trim()) {
    return 'CTA text is required when the donation CTA is enabled.';
  }
  if (config.ctaEnabled && !isSafeAnnouncementLink(config.ctaLink)) {
    return 'CTA link must be an internal site path like /donate or an https:// URL.';
  }
  if (config.startsAt && config.endsAt && new Date(config.startsAt).getTime() >= new Date(config.endsAt).getTime()) {
    return 'The end date must be after the start date.';
  }
  return null;
}

export function getAnnouncementBarStatus(config: AnnouncementBarConfig, now = new Date()): 'live' | 'scheduled' | 'ended' | 'disabled' {
  if (!config.enabled) return 'disabled';
  if (config.startsAt && now.getTime() < new Date(config.startsAt).getTime()) return 'scheduled';
  if (config.endsAt && now.getTime() >= new Date(config.endsAt).getTime()) return 'ended';
  return 'live';
}
