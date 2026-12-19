-- Initial EVFC platform schema. The migration is deliberately seed-free: no fabricated impact or donation records.
CREATE TYPE "DonationStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED', 'REFUNDED', 'CANCELLED');
CREATE TYPE "DonationFrequency" AS ENUM ('ONCE', 'MONTHLY');
CREATE TYPE "PaymentProvider" AS ENUM ('PAYSTACK', 'FLUTTERWAVE', 'STRIPE', 'PAYPAL');
CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'ACTIVE', 'PAUSED', 'COMPLETED', 'ARCHIVED');
CREATE TYPE "AdminRole" AS ENUM ('SUPER_ADMIN', 'ADMINISTRATOR', 'FINANCE_OFFICER', 'CAMPAIGN_MANAGER', 'CONTENT_EDITOR', 'VOLUNTEER_COORDINATOR', 'AUDITOR');
CREATE TYPE "InquiryStatus" AS ENUM ('RECEIVED', 'IN_REVIEW', 'APPROVED', 'DECLINED', 'CLOSED');
CREATE TYPE "ContentStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'PUBLISHED', 'ARCHIVED');

CREATE TABLE "Donor" (
  "id" TEXT NOT NULL,
  "email" VARCHAR(254) NOT NULL,
  "fullName" VARCHAR(160),
  "phone" VARCHAR(32),
  "emailConsent" BOOLEAN NOT NULL DEFAULT false,
  "privacyNotice" VARCHAR(40),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Donor_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Donor_email_key" ON "Donor"("email");
CREATE INDEX "Donor_createdAt_idx" ON "Donor"("createdAt");

CREATE TABLE "Campaign" (
  "id" TEXT NOT NULL,
  "slug" VARCHAR(140) NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "summary" VARCHAR(320) NOT NULL,
  "description" TEXT NOT NULL,
  "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
  "targetAmountMinor" BIGINT,
  "targetCurrency" VARCHAR(3),
  "startsAt" TIMESTAMP(3),
  "endsAt" TIMESTAMP(3),
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Campaign_slug_key" ON "Campaign"("slug");
CREATE INDEX "Campaign_status_publishedAt_idx" ON "Campaign"("status", "publishedAt");
CREATE INDEX "Campaign_endsAt_idx" ON "Campaign"("endsAt");

CREATE TABLE "AdminUser" (
  "id" TEXT NOT NULL,
  "email" VARCHAR(254) NOT NULL,
  "fullName" VARCHAR(160) NOT NULL,
  "passwordHash" VARCHAR(255) NOT NULL,
  "role" "AdminRole" NOT NULL DEFAULT 'ADMINISTRATOR',
  "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
  "disabledAt" TIMESTAMP(3),
  "lastLoginAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AdminUser_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AdminUser_email_key" ON "AdminUser"("email");

CREATE TABLE "CampaignUpdate" (
  "id" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "body" TEXT NOT NULL,
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CampaignUpdate_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CampaignUpdate_campaignId_publishedAt_idx" ON "CampaignUpdate"("campaignId", "publishedAt");

CREATE TABLE "Donation" (
  "id" TEXT NOT NULL,
  "reference" VARCHAR(80) NOT NULL,
  "providerReference" VARCHAR(100),
  "providerTransactionId" VARCHAR(100),
  "donorId" TEXT NOT NULL,
  "campaignId" TEXT,
  "provider" "PaymentProvider" NOT NULL,
  "status" "DonationStatus" NOT NULL DEFAULT 'PENDING',
  "frequency" "DonationFrequency" NOT NULL DEFAULT 'ONCE',
  "currency" VARCHAR(3) NOT NULL,
  "amountMinor" BIGINT NOT NULL,
  "designation" VARCHAR(80) NOT NULL DEFAULT 'general',
  "anonymous" BOOLEAN NOT NULL DEFAULT false,
  "failureCode" VARCHAR(80),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "confirmedAt" TIMESTAMP(3),
  "refundedAt" TIMESTAMP(3),
  CONSTRAINT "Donation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Donation_donorId_fkey" FOREIGN KEY ("donorId") REFERENCES "Donor"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Donation_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Donation_reference_key" ON "Donation"("reference");
CREATE UNIQUE INDEX "Donation_providerReference_key" ON "Donation"("providerReference");
CREATE INDEX "Donation_status_createdAt_idx" ON "Donation"("status", "createdAt");
CREATE INDEX "Donation_donorId_createdAt_idx" ON "Donation"("donorId", "createdAt");
CREATE INDEX "Donation_campaignId_status_idx" ON "Donation"("campaignId", "status");
CREATE INDEX "Donation_provider_createdAt_idx" ON "Donation"("provider", "createdAt");

CREATE TABLE "VolunteerApplication" (
  "id" TEXT NOT NULL,
  "fullName" VARCHAR(160) NOT NULL,
  "email" VARCHAR(254) NOT NULL,
  "phone" VARCHAR(32),
  "location" VARCHAR(160),
  "interestArea" VARCHAR(100) NOT NULL,
  "skills" TEXT,
  "availability" VARCHAR(160),
  "consentAt" TIMESTAMP(3) NOT NULL,
  "status" "InquiryStatus" NOT NULL DEFAULT 'RECEIVED',
  "reviewedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VolunteerApplication_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "VolunteerApplication_status_createdAt_idx" ON "VolunteerApplication"("status", "createdAt");
CREATE INDEX "VolunteerApplication_email_idx" ON "VolunteerApplication"("email");

CREATE TABLE "PartnershipInquiry" (
  "id" TEXT NOT NULL,
  "organization" VARCHAR(180) NOT NULL,
  "contactName" VARCHAR(160) NOT NULL,
  "email" VARCHAR(254) NOT NULL,
  "partnershipType" VARCHAR(100) NOT NULL,
  "message" TEXT NOT NULL,
  "consentAt" TIMESTAMP(3) NOT NULL,
  "status" "InquiryStatus" NOT NULL DEFAULT 'RECEIVED',
  "reviewedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PartnershipInquiry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PartnershipInquiry_status_createdAt_idx" ON "PartnershipInquiry"("status", "createdAt");
CREATE INDEX "PartnershipInquiry_email_idx" ON "PartnershipInquiry"("email");

CREATE TABLE "ContactInquiry" (
  "id" TEXT NOT NULL,
  "fullName" VARCHAR(160) NOT NULL,
  "email" VARCHAR(254) NOT NULL,
  "topic" VARCHAR(100) NOT NULL,
  "message" TEXT NOT NULL,
  "consentAt" TIMESTAMP(3) NOT NULL,
  "status" "InquiryStatus" NOT NULL DEFAULT 'RECEIVED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ContactInquiry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ContactInquiry_status_createdAt_idx" ON "ContactInquiry"("status", "createdAt");

CREATE TABLE "NewsletterSubscriber" (
  "id" TEXT NOT NULL,
  "email" VARCHAR(254) NOT NULL,
  "consentAt" TIMESTAMP(3) NOT NULL,
  "confirmedAt" TIMESTAMP(3),
  "unsubscribedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "NewsletterSubscriber_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NewsletterSubscriber_email_key" ON "NewsletterSubscriber"("email");
CREATE INDEX "NewsletterSubscriber_unsubscribedAt_idx" ON "NewsletterSubscriber"("unsubscribedAt");

CREATE TABLE "AuditLog" (
  "id" TEXT NOT NULL,
  "actorId" TEXT,
  "action" VARCHAR(100) NOT NULL,
  "entityType" VARCHAR(100) NOT NULL,
  "entityId" VARCHAR(100),
  "requestId" VARCHAR(100),
  "details" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "AuditLog_actorId_createdAt_idx" ON "AuditLog"("actorId", "createdAt");
CREATE INDEX "AuditLog_entityType_entityId_idx" ON "AuditLog"("entityType", "entityId");
CREATE INDEX "AuditLog_action_createdAt_idx" ON "AuditLog"("action", "createdAt");

CREATE TABLE "WebhookEvent" (
  "id" TEXT NOT NULL,
  "provider" "PaymentProvider" NOT NULL,
  "eventId" VARCHAR(160) NOT NULL,
  "eventType" VARCHAR(100) NOT NULL,
  "payloadSha256" VARCHAR(64) NOT NULL,
  "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WebhookEvent_provider_eventId_key" ON "WebhookEvent"("provider", "eventId");
CREATE INDEX "WebhookEvent_processedAt_idx" ON "WebhookEvent"("processedAt");

CREATE TABLE "ContentPage" (
  "id" TEXT NOT NULL,
  "slug" VARCHAR(180) NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "content" JSONB NOT NULL,
  "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
  "metaTitle" VARCHAR(180),
  "metaDescription" VARCHAR(320),
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ContentPage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ContentPage_slug_key" ON "ContentPage"("slug");
CREATE INDEX "ContentPage_status_publishedAt_idx" ON "ContentPage"("status", "publishedAt");

CREATE TABLE "Story" (
  "id" TEXT NOT NULL,
  "slug" VARCHAR(180) NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "excerpt" VARCHAR(400) NOT NULL,
  "body" TEXT NOT NULL,
  "imageUrl" VARCHAR(1000),
  "imageAlt" VARCHAR(300),
  "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
  "factsVerifiedAt" TIMESTAMP(3),
  "consentVerifiedAt" TIMESTAMP(3),
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Story_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Story_slug_key" ON "Story"("slug");
CREATE INDEX "Story_status_publishedAt_idx" ON "Story"("status", "publishedAt");

CREATE TABLE "ImpactMetric" (
  "id" TEXT NOT NULL,
  "key" VARCHAR(100) NOT NULL,
  "label" VARCHAR(160) NOT NULL,
  "value" DECIMAL(20,4) NOT NULL,
  "unit" VARCHAR(40),
  "periodStart" TIMESTAMP(3),
  "periodEnd" TIMESTAMP(3),
  "sourceReference" VARCHAR(500) NOT NULL,
  "verifiedAt" TIMESTAMP(3),
  "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ImpactMetric_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ImpactMetric_key_key" ON "ImpactMetric"("key");
CREATE INDEX "ImpactMetric_status_verifiedAt_idx" ON "ImpactMetric"("status", "verifiedAt");

CREATE TABLE "FinancialReport" (
  "id" TEXT NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "reportingYear" INTEGER NOT NULL,
  "fileUrl" VARCHAR(1000) NOT NULL,
  "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
  "reviewedAt" TIMESTAMP(3),
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FinancialReport_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FinancialReport_title_reportingYear_key" ON "FinancialReport"("title", "reportingYear");
CREATE INDEX "FinancialReport_status_reportingYear_idx" ON "FinancialReport"("status", "reportingYear");

ALTER TABLE "CampaignUpdate" ADD CONSTRAINT "CampaignUpdate_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
