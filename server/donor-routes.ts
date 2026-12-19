import express from 'express';
import { DonationStatus } from '@prisma/client';
import { getPrisma } from './db.js';
import { requireDonor } from './auth-routes.js';

export const donorRouter = express.Router();
donorRouter.use(requireDonor);

donorRouter.get('/me', async (_request, response) => {
  const database = getPrisma();
  const donor = response.locals.donor as { id: string; email: string; fullName: string | null; emailConsent: boolean };
  if (!database) { response.status(503).json({ error: 'DONOR_SERVICE_UNAVAILABLE' }); return; }
  try {
    const [donationCount, confirmedCount, totals] = await Promise.all([
      database.donation.count({ where: { donorId: donor.id } }),
      database.donation.count({ where: { donorId: donor.id, status: DonationStatus.SUCCEEDED } }),
      database.donation.groupBy({
        by: ['currency', 'status'],
        where: { donorId: donor.id, status: { in: [DonationStatus.SUCCEEDED, DonationStatus.REFUNDED] } },
        _sum: { amountMinor: true },
      }),
    ]);
    response.setHeader('Cache-Control', 'no-store');
    response.json({
      donor: { id: donor.id, email: donor.email, fullName: donor.fullName, emailConsent: donor.emailConsent },
      summary: {
        donationCount,
        confirmedCount,
        totalsByCurrency: totals.map((total) => ({ currency: total.currency, status: total.status, amountMinor: total._sum.amountMinor?.toString() ?? '0' })),
      },
    });
  } catch {
    response.status(503).json({ error: 'DONOR_DATA_UNAVAILABLE' });
  }
});

donorRouter.get('/donations', async (_request, response) => {
  const database = getPrisma();
  const donor = response.locals.donor as { id: string };
  if (!database) { response.status(503).json({ error: 'DONOR_SERVICE_UNAVAILABLE' }); return; }
  try {
    const donations = await database.donation.findMany({
      where: { donorId: donor.id },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: {
        id: true,
        reference: true,
        status: true,
        frequency: true,
        currency: true,
        amountMinor: true,
        designation: true,
        anonymous: true,
        createdAt: true,
        confirmedAt: true,
        refundedAt: true,
      },
    });
    response.setHeader('Cache-Control', 'no-store');
    response.json({ donations: donations.map((donation) => ({ ...donation, amountMinor: donation.amountMinor.toString() })) });
  } catch {
    response.status(503).json({ error: 'DONATION_HISTORY_UNAVAILABLE' });
  }
});
