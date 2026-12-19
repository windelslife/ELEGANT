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

export const inquiryRouter = Router();

const inquiryLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });

inquiryRouter.post('/contact', inquiryLimiter, async (request, response) => {
  const parsed = contactInquirySchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_CONTACT_INQUIRY' }); return; }
  if (honeypotTripped(parsed.data.website)) { response.status(201).json(inquiryAcceptedResponse); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'INQUIRY_UNAVAILABLE' }); return; }
  try {
    await database.contactInquiry.create({
      data: {
        fullName: parsed.data.fullName,
        email: normalizeEmail(parsed.data.email),
        topic: parsed.data.topic,
        message: parsed.data.message,
        consentAt: new Date(),
      },
    });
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
    await database.volunteerApplication.create({
      data: {
        fullName: parsed.data.fullName,
        email: normalizeEmail(parsed.data.email),
        phone: parsed.data.phone || null,
        location: parsed.data.location || null,
        interestArea: parsed.data.interestArea,
        skills: parsed.data.skills || null,
        availability: parsed.data.availability || null,
        consentAt: new Date(),
      },
    });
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
    await database.partnershipInquiry.create({
      data: {
        organization: parsed.data.organization,
        contactName: parsed.data.contactName,
        email: normalizeEmail(parsed.data.email),
        partnershipType: parsed.data.partnershipType,
        message: parsed.data.message,
        consentAt: new Date(),
      },
    });
    response.status(201).json(inquiryAcceptedResponse);
  } catch { response.status(503).json({ error: 'INQUIRY_SUBMISSION_FAILED' }); }
});

inquiryRouter.post('/newsletter', inquiryLimiter, async (request, response) => {
  const parsed = newsletterSubscriptionSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_NEWSLETTER_SUBSCRIPTION' }); return; }
  if (honeypotTripped(parsed.data.website)) { response.json(inquiryAcceptedResponse); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'INQUIRY_UNAVAILABLE' }); return; }
  try {
    const email = normalizeEmail(parsed.data.email);
    const existing = await database.newsletterSubscriber.findUnique({ where: { email } });
    if (!existing) {
      await database.newsletterSubscriber.create({ data: { email, consentAt: new Date() } });
    } else if (existing.unsubscribedAt) {
      await database.newsletterSubscriber.update({ where: { email }, data: { unsubscribedAt: null, confirmedAt: null, consentAt: new Date() } });
    }
    response.json(inquiryAcceptedResponse);
  } catch { response.status(503).json({ error: 'INQUIRY_SUBMISSION_FAILED' }); }
});
