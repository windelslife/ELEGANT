import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isReviewPubliclyVisible,
  nextPublishedAt,
  publicReviewSelect,
  reviewSubmissionSchema,
  reviewTopics,
} from './review-rules.js';

const validReview = {
  name: 'Chinedu O.',
  email: 'Chinedu@Example.org',
  rating: 5,
  topic: 'Website & information',
  message: 'The website explains EVFC’s priorities and policies clearly and honestly.',
  consent: true,
};

test('accepts a valid review submission with rating 1 to 5 and publication consent', () => {
  for (const rating of [1, 2, 3, 4, 5]) {
    const parsed = reviewSubmissionSchema.safeParse({ ...validReview, rating });
    assert.equal(parsed.success, true);
  }
  for (const topic of reviewTopics) {
    assert.equal(reviewSubmissionSchema.safeParse({ ...validReview, topic }).success, true);
  }
});

test('rejects reviews without consent, with out-of-range ratings, or too short/long', () => {
  assert.equal(reviewSubmissionSchema.safeParse({ ...validReview, consent: false }).success, false);
  assert.equal(reviewSubmissionSchema.safeParse({ ...validReview, rating: 0 }).success, false);
  assert.equal(reviewSubmissionSchema.safeParse({ ...validReview, rating: 6 }).success, false);
  assert.equal(reviewSubmissionSchema.safeParse({ ...validReview, rating: 4.5 }).success, false);
  assert.equal(reviewSubmissionSchema.safeParse({ ...validReview, rating: '5' }).success, false);
  assert.equal(reviewSubmissionSchema.safeParse({ ...validReview, message: 'Nice.' }).success, false);
  assert.equal(reviewSubmissionSchema.safeParse({ ...validReview, message: 'a'.repeat(1201) }).success, false);
});

test('rejects unknown review topics and unexpected fields such as self-approved status', () => {
  assert.equal(reviewSubmissionSchema.safeParse({ ...validReview, topic: 'Programme participant' }).success, false);
  assert.equal(reviewSubmissionSchema.safeParse({ ...validReview, status: 'APPROVED' }).success, false);
  assert.equal(reviewSubmissionSchema.safeParse({ ...validReview, email: 'not-an-email' }).success, false);
});

test('public projection exposes only consent-friendly public review fields, never email', () => {
  assert.deepEqual(Object.keys(publicReviewSelect).sort(), ['id', 'message', 'name', 'publishedAt', 'rating', 'topic']);
  assert.equal('email' in publicReviewSelect, false);
});

test('only APPROVED reviews are publicly visible and publication timestamps follow status', () => {
  const now = new Date('2026-12-20T10:00:00.000Z');
  const earlier = new Date('2026-12-01T10:00:00.000Z');
  assert.equal(isReviewPubliclyVisible('APPROVED'), true);
  for (const status of ['RECEIVED', 'IN_REVIEW', 'DECLINED', 'CLOSED']) {
    assert.equal(isReviewPubliclyVisible(status), false);
    assert.equal(nextPublishedAt(status, now, earlier), null);
  }
  assert.equal(nextPublishedAt('APPROVED', now, null)?.toISOString(), now.toISOString());
  assert.equal(nextPublishedAt('APPROVED', now, earlier)?.toISOString(), earlier.toISOString());
});
