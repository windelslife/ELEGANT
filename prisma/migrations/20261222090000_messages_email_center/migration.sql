-- CreateEnum
CREATE TYPE "EmailDirection" AS ENUM ('INBOUND', 'OUTBOUND', 'DRAFT');

-- CreateEnum
CREATE TYPE "EmailFolder" AS ENUM ('INBOX', 'SENT', 'DRAFTS', 'ARCHIVED', 'SPAM', 'TRASH');

-- CreateEnum
CREATE TYPE "MessageWorkflow" AS ENUM ('OPEN', 'PENDING_RESPONSE', 'IN_PROGRESS', 'REPLIED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "MessageSource" AS ENUM ('CONTACT', 'PARTNERSHIP', 'VOLUNTEER', 'REVIEW', 'DONATION', 'NEWSLETTER', 'WEBSITE', 'IMAP', 'MANUAL');

-- CreateEnum
CREATE TYPE "EmailSendState" AS ENUM ('QUEUED', 'SENDING', 'SENT', 'FAILED');

-- CreateEnum
CREATE TYPE "MailEncryption" AS ENUM ('SSL', 'STARTTLS', 'NONE');

-- CreateTable
CREATE TABLE "EmailAccount" (
    "id" TEXT NOT NULL,
    "address" VARCHAR(254) NOT NULL,
    "displayName" VARCHAR(160) NOT NULL,
    "department" VARCHAR(120),
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "fromName" VARCHAR(160),
    "replyTo" VARCHAR(254),
    "smtpHost" VARCHAR(255) NOT NULL,
    "smtpPort" INTEGER NOT NULL DEFAULT 465,
    "smtpEncryption" "MailEncryption" NOT NULL DEFAULT 'SSL',
    "smtpUsername" VARCHAR(254),
    "smtpPasswordEnc" VARCHAR(2048),
    "smtpTimeoutSec" INTEGER NOT NULL DEFAULT 30,
    "imapEnabled" BOOLEAN NOT NULL DEFAULT false,
    "imapHost" VARCHAR(255),
    "imapPort" INTEGER DEFAULT 993,
    "imapEncryption" "MailEncryption" NOT NULL DEFAULT 'SSL',
    "imapUsername" VARCHAR(254),
    "imapPasswordEnc" VARCHAR(2048),
    "imapFolder" VARCHAR(200) NOT NULL DEFAULT 'INBOX',
    "imapLastUid" INTEGER NOT NULL DEFAULT 0,
    "lastSyncAt" TIMESTAMP(3),
    "lastSyncError" VARCHAR(1000),
    "lastTestAt" TIMESTAMP(3),
    "lastTestError" VARCHAR(1000),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailThread" (
    "id" TEXT NOT NULL,
    "subject" VARCHAR(500) NOT NULL,
    "source" "MessageSource" NOT NULL DEFAULT 'WEBSITE',
    "externalKey" VARCHAR(255),
    "status" "MessageWorkflow" NOT NULL DEFAULT 'OPEN',
    "accountId" TEXT,
    "assignedToId" TEXT,
    "contactEmail" VARCHAR(254),
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailThread_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailMessage" (
    "id" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "accountId" TEXT,
    "direction" "EmailDirection" NOT NULL,
    "folder" "EmailFolder" NOT NULL DEFAULT 'INBOX',
    "clientToken" VARCHAR(64),
    "messageIdHeader" VARCHAR(500),
    "imapDedupeKey" VARCHAR(320),
    "inReplyTo" VARCHAR(500),
    "referencesHeader" VARCHAR(2000),
    "fromName" VARCHAR(160),
    "fromEmail" VARCHAR(254) NOT NULL,
    "toJson" JSONB NOT NULL,
    "ccJson" JSONB,
    "bccJson" JSONB,
    "subject" VARCHAR(500) NOT NULL,
    "bodyText" TEXT NOT NULL,
    "bodyHtml" TEXT,
    "readAt" TIMESTAMP(3),
    "starred" BOOLEAN NOT NULL DEFAULT false,
    "sendState" "EmailSendState",
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "lastSendError" VARCHAR(2000),
    "sentAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "externalAt" TIMESTAMP(3),
    "draftSavedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailAttachment" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "filename" VARCHAR(200) NOT NULL,
    "contentType" VARCHAR(150) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "storagePath" VARCHAR(600) NOT NULL,
    "contentId" VARCHAR(254),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailInternalNote" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "authorId" TEXT,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailInternalNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailTemplate" (
    "id" TEXT NOT NULL,
    "key" VARCHAR(100) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "category" VARCHAR(40) NOT NULL DEFAULT 'ACKNOWLEDGEMENT',
    "subject" VARCHAR(500) NOT NULL,
    "bodyText" TEXT NOT NULL,
    "bodyHtml" TEXT,
    "description" VARCHAR(320),
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailDeliveryLog" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL,
    "state" VARCHAR(20) NOT NULL,
    "error" VARCHAR(2000),
    "durationMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailDeliveryLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmailAccount_address_key" ON "EmailAccount"("address");

-- CreateIndex
CREATE INDEX "EmailAccount_enabled_idx" ON "EmailAccount"("enabled");

-- CreateIndex
CREATE UNIQUE INDEX "EmailThread_externalKey_key" ON "EmailThread"("externalKey");

-- CreateIndex
CREATE INDEX "EmailThread_source_lastMessageAt_idx" ON "EmailThread"("source", "lastMessageAt");

-- CreateIndex
CREATE INDEX "EmailThread_assignedToId_lastMessageAt_idx" ON "EmailThread"("assignedToId", "lastMessageAt");

-- CreateIndex
CREATE INDEX "EmailThread_status_lastMessageAt_idx" ON "EmailThread"("status", "lastMessageAt");

-- CreateIndex
CREATE UNIQUE INDEX "EmailMessage_clientToken_key" ON "EmailMessage"("clientToken");

-- CreateIndex
CREATE UNIQUE INDEX "EmailMessage_imapDedupeKey_key" ON "EmailMessage"("imapDedupeKey");

-- CreateIndex
CREATE INDEX "EmailMessage_threadId_externalAt_idx" ON "EmailMessage"("threadId", "externalAt");

-- CreateIndex
CREATE INDEX "EmailMessage_folder_readAt_idx" ON "EmailMessage"("folder", "readAt");

-- CreateIndex
CREATE INDEX "EmailMessage_sendState_nextAttemptAt_idx" ON "EmailMessage"("sendState", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "EmailMessage_direction_receivedAt_idx" ON "EmailMessage"("direction", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "EmailAttachment_storagePath_key" ON "EmailAttachment"("storagePath");

-- CreateIndex
CREATE INDEX "EmailAttachment_messageId_idx" ON "EmailAttachment"("messageId");

-- CreateIndex
CREATE INDEX "EmailInternalNote_messageId_createdAt_idx" ON "EmailInternalNote"("messageId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "EmailTemplate_key_key" ON "EmailTemplate"("key");

-- CreateIndex
CREATE INDEX "EmailTemplate_category_enabled_idx" ON "EmailTemplate"("category", "enabled");

-- CreateIndex
CREATE INDEX "EmailDeliveryLog_messageId_createdAt_idx" ON "EmailDeliveryLog"("messageId", "createdAt");

-- CreateIndex
CREATE INDEX "EmailDeliveryLog_state_createdAt_idx" ON "EmailDeliveryLog"("state", "createdAt");

-- AddForeignKey
ALTER TABLE "EmailAccount" ADD CONSTRAINT "EmailAccount_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailThread" ADD CONSTRAINT "EmailThread_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "EmailAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailThread" ADD CONSTRAINT "EmailThread_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "EmailThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "EmailAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailAttachment" ADD CONSTRAINT "EmailAttachment_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "EmailMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailInternalNote" ADD CONSTRAINT "EmailInternalNote_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "EmailMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailInternalNote" ADD CONSTRAINT "EmailInternalNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailTemplate" ADD CONSTRAINT "EmailTemplate_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailDeliveryLog" ADD CONSTRAINT "EmailDeliveryLog_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "EmailMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

