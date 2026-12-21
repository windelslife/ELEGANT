import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { getPrisma } from './db.js';
import { normalizeEmail } from './auth-security.js';
import {
  contactInquirySchema,
  honeypotTripped,
  inquiryAcceptedResponse,
  newsletterSubscriptionSchema,
  partnershipInquirySchema,
  volunteerInquirySchema,
} from './inquiry-rules.js';
import { confirmationUrl, doubleOptInEnabled, newToken } from './newsletter-rules.js';
import { reviewSubmissionSchema } from './review-rules.js';
import { sendNewsletterConfirmation } from './email.js';
import { captureWebsiteMessage } from './messaging-store.js';

export const inquiryRouter = Router();

const inquiryLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });

inquiryRouter.post('/contact', inquiryLimiter, async (request, response) => {
  const parsed = contactInquirySchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_CONTACT_INQUIRY' }); return; }
  if (honeypotTripped(parsed.data.website)) { response.status(201).json(inquiryAcceptedResponse); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'INQUIRY_UNAVAILABLE' }); return; }
  try {
    const created = await database.contactInquiry.create({
      data: {
        fullName: parsed.data.fullName,
        email: normalizeEmail(parsed.data.email),
        topic: parsed.data.topic,
        message: parsed.data.message,
        consentAt: new Date(),
      },
    });
    void captureWebsiteMessage({
      source: 'CONTACT',
      externalKey: `contact:${created.id}`,
      fromName: created.fullName,
      fromEmail: created.email,
      subject: created.topic,
      bodyText: created.message,
    }).catch(() => undefined);
    response.status(201).json(inquiryAcceptedResponse);
  } catch { response.status(503).json({ error: 'INQUIRY_SUBMISSION_FAILED' }); }
});

inquiryRouter.post('/volunteers', inquiryLimiter, async (request, response) => {
  const parsed = volunteerInquirySchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_VOLUNTEER_INQUIRY' }); return; }
  if (honeypotTripped(parsed.data.website)) { response.status(201).json(inquiryAcceptedResponse); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'INQUIRY_UNAVAILABLE' }); return; }
  try {
    const created = await database.volunteerApplication.create({
      data: {
        fullName: parsed.data.fullName,
        email: normalizeEmail(parsed.data.email),
        phone: parsed.data.phone || null,
        location: parsed.data.location || null,
        country: parsed.data.country || null,
        interestArea: parsed.data.interestArea,
        skills: parsed.data.skills || null,
        experience: parsed.data.experience || null,
        motivation: parsed.data.motivation || null,
        availability: parsed.data.availability || null,
        consentAt: new Date(),
      },
    });
    void captureWebsiteMessage({
      source: 'VOLUNTEER',
      externalKey: `volunteer:${created.id}`,
      fromName: created.fullName,
      fromEmail: created.email,
      subject: `Volunteer application — ${created.interestArea}`,
      bodyText: [
        `Interest area: ${created.interestArea}`,
        created.phone ? `Phone: ${created.phone}` : null,
        created.location ? `Location: ${created.location}` : null,
        created.skills ? `Skills: ${created.skills}` : null,
        created.availability ? `Availability: ${created.availability}` : null,
      ].filter((line) => line !== null).join('\n').trim() || `Volunteer application from ${created.fullName}.`,
    }).catch(() => undefined);
    response.status(201).json(inquiryAcceptedResponse);
  } catch { response.status(503).json({ error: 'INQUIRY_SUBMISSION_FAILED' }); }
});

inquiryRouter.post('/partnerships', inquiryLimiter, async (request, response) => {
  const parsed = partnershipInquirySchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_PARTNERSHIP_INQUIRY' }); return; }
  if (honeypotTripped(parsed.data.website)) { response.status(201).json(inquiryAcceptedResponse); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'INQUIRY_UNAVAILABLE' }); return; }
  try {
    const created = await database.partnershipInquiry.create({
      data: {
        organization: parsed.data.organization,
        contactName: parsed.data.contactName,
        email: normalizeEmail(parsed.data.email),
        partnershipType: parsed.data.partnershipType,
        message: parsed.data.message,
        consentAt: new Date(),
      },
    });
    void captureWebsiteMessage({
      source: 'PARTNERSHIP',
      externalKey: `partnership:${created.id}`,
      fromName: `${created.contactName} (${created.organization})`,
      fromEmail: created.email,
      subject: `Partnership inquiry — ${created.organization}`,
      bodyText: `Partnership type: ${created.partnershipType}\nOrganisation: ${created.organization}\n\n${created.message}`,
    }).catch(() => undefined);
    response.status(201).json(inquiryAcceptedResponse);
  } catch { response.status(503).json({ error: 'INQUIRY_SUBMISSION_FAILED' }); }
});

inquiryRouter.post('/reviews', inquiryLimiter, async (request, response) => {
  const parsed = reviewSubmissionSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_REVIEW_SUBMISSION' }); return; }
  if (honeypotTripped(parsed.data.website)) { response.status(201).json(inquiryAcceptedResponse); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'REVIEW_UNAVAILABLE' }); return; }
  try {
    const created = await database.review.create({
      data: {
        name: parsed.data.name,
        email: normalizeEmail(parsed.data.email),
        rating: parsed.data.rating,
        topic: parsed.data.topic,
        message: parsed.data.message,
        consentAt: new Date(),
      },
    });
    void captureWebsiteMessage({
      source: 'REVIEW',
      externalKey: `review:${created.id}`,
      fromName: created.name,
      fromEmail: created.email,
      subject: `Website review — ${created.topic}`,
      bodyText: `Rating: ${created.rating}/5\nTopic: ${created.topic}\n\n${created.message}`,
    }).catch(() => undefined);
    response.status(201).json(inquiryAcceptedResponse);
  } catch { response.status(503).json({ error: 'REVIEW_SUBMISSION_FAILED' }); }
});

inquiryRouter.post('/newsletter', inquiryLimiter, async (request, response) => {
  const parsed = newsletterSubscriptionSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_NEWSLETTER_SUBSCRIPTION' }); return; }
  if (honeypotTripped(parsed.data.website)) { response.json(inquiryAcceptedResponse); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'INQUIRY_UNAVAILABLE' }); return; }
  try {
    const email = normalizeEmail(parsed.data.email);
    const now = new Date();
    const consentText = parsed.data.consentText?.trim() || 'I agree to receive email updates from EVFC. I understand that I can unsubscribe at any time.';
    const source = parsed.data.source || 'footer_form';
    const optIn = doubleOptInEnabled();
    const existing = await database.newsletterSubscriber.findUnique({ where: { email } });
    let confirmationToken: string | null = null;
    if (!existing) {
      const created = await database.newsletterSubscriber.create({
        data: {
          email,
          source,
          consentAt: now,
          consentText,
          status: optIn ? 'PENDING' : 'SUBSCRIBED',
          confirmToken: optIn ? newToken() : null,
          unsubscribeToken: newToken(),
          ...(optIn ? {} : { confirmedAt: now }),
        },
      });
      confirmationToken = created.confirmToken;
    } else if (existing.status === 'UNSUBSCRIBED') {
      const resubscribed = await database.newsletterSubscriber.update({
        where: { email },
        data: {
          status: optIn ? 'PENDING' : 'SUBSCRIBED',
          source,
          consentAt: now,
          consentText,
          unsubscribedAt: null,
          confirmedAt: optIn ? null : now,
          confirmToken: optIn ? newToken() : null,
          unsubscribeToken: existing.unsubscribeToken || newToken(),
        },
      });
      confirmationToken = resubscribed.confirmToken;
    }
    if (confirmationToken) {
      const url = confirmationUrl(confirmationToken);
      if (url) void sendNewsletterConfirmation(email, url).catch(() => undefined);
    }
    // Duplicate of an active subscription: acknowledge identically so addresses cannot be probed.
    response.json(inquiryAcceptedResponse);
  } catch { response.status(503).json({ error: 'INQUIRY_SUBMISSION_FAILED' }); }
});

inquiryRouter.get('/newsletter/confirm', inquiryLimiter, async (request, response) => {
  const token = typeof request.query.token === 'string' ? request.query.token.trim() : '';
  if (!/^[0-9a-f]{48}$/i.test(token)) { response.status(400).json({ error: 'INVALID_TOKEN' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'INQUIRY_UNAVAILABLE' }); return; }
  try {
    const subscriber = await database.newsletterSubscriber.findUnique({ where: { confirmToken: token } });
    if (!subscriber) { response.status(404).json({ error: 'TOKEN_NOT_FOUND' }); return; }
    if (subscriber.status === 'UNSUBSCRIBED') { response.json({ confirmed: false, reason: 'UNSUBSCRIBED' }); return; }
    await database.newsletterSubscriber.update({
      where: { id: subscriber.id },
      data: { status: 'SUBSCRIBED', confirmedAt: new Date(), confirmToken: null, unsubscribedAt: null },
    });
    response.json({ confirmed: true });
  } catch { response.status(503).json({ error: 'INQUIRY_UNAVAILABLE' }); }
});

inquiryRouter.get('/newsletter/unsubscribe', inquiryLimiter, async (request, response) => {
  const token = typeof request.query.token === 'string' ? request.query.token.trim() : '';
  if (!/^[0-9a-f]{48}$/i.test(token)) { response.status(400).json({ error: 'INVALID_TOKEN' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'INQUIRY_UNAVAILABLE' }); return; }
  try {
    const subscriber = await database.newsletterSubscriber.findUnique({ where: { unsubscribeToken: token } });
    if (!subscriber) { response.status(404).json({ error: 'TOKEN_NOT_FOUND' }); return; }
    if (subscriber.status !== 'UNSUBSCRIBED') {
      await database.newsletterSubscriber.update({
        where: { id: subscriber.id },
        data: { status: 'UNSUBSCRIBED', unsubscribedAt: new Date(), confirmToken: null },
      });
    }
    response.json({ unsubscribed: true });
  } catch { response.status(503).json({ error: 'INQUIRY_UNAVAILABLE' }); }
});
