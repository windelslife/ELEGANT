CREATE TYPE "NewsletterStatus" AS ENUM ('PENDING', 'SUBSCRIBED', 'UNSUBSCRIBED');
CREATE TYPE "NewsletterCampaignStatus" AS ENUM ('DRAFT', 'SENT');

ALTER TABLE "NewsletterSubscriber" ADD COLUMN "status" "NewsletterStatus" NOT NULL DEFAULT 'SUBSCRIBED';
ALTER TABLE "NewsletterSubscriber" ADD COLUMN "source" VARCHAR(120) NOT NULL DEFAULT 'footer_form';
ALTER TABLE "NewsletterSubscriber" ADD COLUMN "consentText" VARCHAR(400);
ALTER TABLE "NewsletterSubscriber" ADD COLUMN "confirmToken" TEXT;
ALTER TABLE "NewsletterSubscriber" ADD COLUMN "unsubscribeToken" TEXT;
ALTER TABLE "NewsletterSubscriber" ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE UNIQUE INDEX "NewsletterSubscriber_confirmToken_key" ON "NewsletterSubscriber"("confirmToken");
CREATE UNIQUE INDEX "NewsletterSubscriber_unsubscribeToken_key" ON "NewsletterSubscriber"("unsubscribeToken");
CREATE INDEX "NewsletterSubscriber_status_idx" ON "NewsletterSubscriber"("status");

CREATE TABLE "NewsletterCampaign" (
    "id" TEXT NOT NULL,
    "subject" VARCHAR(200) NOT NULL,
    "body" TEXT NOT NULL,
    "status" "NewsletterCampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "recipientCount" INTEGER NOT NULL DEFAULT 0,
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdByName" VARCHAR(160),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    CONSTRAINT "NewsletterCampaign_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "NewsletterCampaign_createdAt_idx" ON "NewsletterCampaign"("createdAt");
