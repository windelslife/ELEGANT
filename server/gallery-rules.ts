import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a YYYY-MM-DD date.');

export const galleryImageInputSchema = z.object({
  imageUrl: z.string().trim().min(3).max(1000),
  altText: z.string().trim().min(3).max(300),
  caption: z.string().trim().max(400).nullable().optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
  consentVerifiedAt: isoDate.nullable().optional(),
}).strict();

export type GalleryImageInput = z.infer<typeof galleryImageInputSchema>;

/** Gallery images must come from the CMS media library or an https link. */
export function isSafeGalleryImageUrl(value: string | null | undefined) {
  if (!value) return false;
  if (/^\/api\/content\/media\/[a-z0-9]{20,32}$/i.test(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
}

export type PublicGalleryRecord = {
  id: string;
  imageUrl: string;
  altText: string;
  caption: string | null;
  sortOrder: number;
  consentVerifiedAt: Date | null;
  status: string;
};

export type PublicGalleryImage = {
  id: string;
  imageUrl: string;
  altText: string;
  caption: string | null;
  sortOrder: number;
};

/** Only consent-verified, published photographs are public, in curator order. */
export function publicGalleryImages(records: PublicGalleryRecord[]) {
  return records
    .filter((record) => record.status === 'PUBLISHED' && record.consentVerifiedAt)
    .map((record) => ({
      id: record.id,
      imageUrl: record.imageUrl,
      altText: record.altText,
      caption: record.caption,
      sortOrder: record.sortOrder,
    }))
    .sort((left, right) => left.sortOrder - right.sortOrder || left.id.localeCompare(right.id));
}
