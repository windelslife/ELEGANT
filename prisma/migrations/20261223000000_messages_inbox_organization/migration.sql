-- CreateEnum
CREATE TYPE "EmailCategory" AS ENUM ('PRIMARY', 'PROMOTIONS', 'SOCIAL', 'UPDATES', 'DONATION', 'PARTNERSHIP', 'VOLUNTEER');

-- AlterEnum
ALTER TYPE "EmailFolder" ADD VALUE 'SCHEDULED';

-- AlterTable
ALTER TABLE "EmailThread" ADD COLUMN     "category" "EmailCategory" NOT NULL DEFAULT 'PRIMARY',
ADD COLUMN     "important" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "snoozedUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "EmailMessage" ADD COLUMN     "scheduledFor" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "EmailLabel" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "color" VARCHAR(20) NOT NULL DEFAULT '#123C2E',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailLabel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailThreadLabel" (
    "threadId" TEXT NOT NULL,
    "labelId" TEXT NOT NULL,
    "appliedBy" TEXT,
    "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailThreadLabel_pkey" PRIMARY KEY ("threadId","labelId")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmailLabel_name_key" ON "EmailLabel"("name");

-- CreateIndex
CREATE INDEX "EmailLabel_name_idx" ON "EmailLabel"("name");

-- CreateIndex
CREATE INDEX "EmailThreadLabel_labelId_idx" ON "EmailThreadLabel"("labelId");

-- CreateIndex
CREATE INDEX "EmailThread_category_lastMessageAt_idx" ON "EmailThread"("category", "lastMessageAt");

-- CreateIndex
CREATE INDEX "EmailThread_snoozedUntil_idx" ON "EmailThread"("snoozedUntil");

-- CreateIndex
CREATE INDEX "EmailMessage_folder_scheduledFor_idx" ON "EmailMessage"("folder", "scheduledFor");

-- AddForeignKey
ALTER TABLE "EmailLabel" ADD CONSTRAINT "EmailLabel_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailThreadLabel" ADD CONSTRAINT "EmailThreadLabel_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "EmailThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailThreadLabel" ADD CONSTRAINT "EmailThreadLabel_labelId_fkey" FOREIGN KEY ("labelId") REFERENCES "EmailLabel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

