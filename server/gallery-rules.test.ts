import assert from 'node:assert/strict';
import test from 'node:test';
import {
  galleryImageInputSchema,
  isSafeGalleryImageUrl,
  publicGalleryImages,
} from './gallery-rules.js';

const validImage = {
  imageUrl: '/api/content/media/cmxtestasset0000000000ab',
  altText: 'Volunteers packing food parcels at the community hall',
  caption: 'Food parcel preparation, Kano',
  sortOrder: 2,
  consentVerifiedAt: '2026-12-01',
};

test('accepts a complete gallery image with consent date', () => {
  const parsed = galleryImageInputSchema.safeParse(validImage);
  assert.equal(parsed.success, true);
});

test('requires alt text and rejects unknown fields', () => {
  assert.equal(galleryImageInputSchema.safeParse({ ...validImage, altText: '' }).success, false);
  assert.equal(galleryImageInputSchema.safeParse({ ...validImage, altText: 'x' }).success, false);
  assert.equal(galleryImageInputSchema.safeParse({ ...validImage, photographer: 'Jane' }).success, false);
});

test('rejects malformed consent dates and bad sort orders', () => {
  assert.equal(galleryImageInputSchema.safeParse({ ...validImage, consentVerifiedAt: 'yesterday' }).success, false);
  assert.equal(galleryImageInputSchema.safeParse({ ...validImage, sortOrder: -1 }).success, false);
  assert.equal(galleryImageInputSchema.safeParse({ ...validImage, sortOrder: 1.5 }).success, false);
});

test('image URLs allow CMS media paths and https links only', () => {
  assert.equal(isSafeGalleryImageUrl('/api/content/media/cmxtestasset0000000000ab'), true);
  assert.equal(isSafeGalleryImageUrl('https://cdn.example.org/photo.jpg'), true);
  assert.equal(isSafeGalleryImageUrl('http://cdn.example.org/photo.jpg'), false);
  assert.equal(isSafeGalleryImageUrl('javascript:alert(1)'), false);
  assert.equal(isSafeGalleryImageUrl('https://user:pass@example.org/x.jpg'), false);
  assert.equal(isSafeGalleryImageUrl(''), false);
  assert.equal(isSafeGalleryImageUrl(null), false);
});

test('only consent-verified published photographs are public', () => {
  const base = { altText: 'Alt text for the photograph', caption: null, sortOrder: 0, consentVerifiedAt: new Date('2026-12-01T00:00:00.000Z') };
  const records = [
    { ...base, id: 'img-a', imageUrl: 'https://cdn.example.org/a.jpg', status: 'PUBLISHED' },
    { ...base, id: 'img-b', imageUrl: 'https://cdn.example.org/b.jpg', status: 'DRAFT' },
    { ...base, id: 'img-c', imageUrl: 'https://cdn.example.org/c.jpg', status: 'PUBLISHED', consentVerifiedAt: null },
  ];
  const publicRows = publicGalleryImages(records);
  assert.deepEqual(publicRows.map((row) => row.id), ['img-a']);
  assert.equal('status' in publicRows[0], false);
  assert.equal('consentVerifiedAt' in publicRows[0], false);
});

test('public images follow sort order with id tie-break', () => {
  const base = { altText: 'Alt', caption: null, consentVerifiedAt: new Date('2026-12-01T00:00:00.000Z'), status: 'PUBLISHED' };
  const records = [
    { ...base, id: 'img-z', imageUrl: 'https://cdn.example.org/z.jpg', sortOrder: 5 },
    { ...base, id: 'img-a', imageUrl: 'https://cdn.example.org/a.jpg', sortOrder: 1 },
    { ...base, id: 'img-b', imageUrl: 'https://cdn.example.org/b.jpg', sortOrder: 1 },
  ];
  const publicRows = publicGalleryImages(records);
  assert.deepEqual(publicRows.map((row) => row.id), ['img-a', 'img-b', 'img-z']);
  assert.deepEqual(publicRows.map((row) => row.sortOrder), [1, 1, 5]);
});
