-- Upcoming-events countdown support: official event timezone (stored instants
-- remain absolute UTC timestamps in PostgreSQL), optional online meeting link,
-- homepage featuring, and scheduled publication of the event notice itself.
ALTER TABLE "Event"
  ADD COLUMN "timezone" VARCHAR(64) NOT NULL DEFAULT 'Africa/Lagos',
  ADD COLUMN "meetingUrl" VARCHAR(1000),
  ADD COLUMN "featuredOnHomepage" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "scheduledAt" TIMESTAMP(3);

CREATE INDEX "Event_status_scheduledAt_idx" ON "Event"("status", "scheduledAt");

CREATE INDEX "Event_status_featuredOnHomepage_startsAt_idx" ON "Event"("status", "featuredOnHomepage", "startsAt");
