CREATE TABLE "Review" (
  "id" TEXT NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "email" VARCHAR(254) NOT NULL,
  "rating" INTEGER NOT NULL,
  "topic" VARCHAR(80) NOT NULL,
  "message" TEXT NOT NULL,
  "consentAt" TIMESTAMP(3) NOT NULL,
  "status" "InquiryStatus" NOT NULL DEFAULT 'RECEIVED',
  "publishedAt" TIMESTAMP(3),
  "reviewedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Review_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Review_rating_range_check" CHECK ("rating" >= 1 AND "rating" <= 5)
);
CREATE INDEX "Review_status_publishedAt_idx" ON "Review"("status", "publishedAt");
CREATE INDEX "Review_status_createdAt_idx" ON "Review"("status", "createdAt");
