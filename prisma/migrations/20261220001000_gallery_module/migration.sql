ALTER TYPE "CmsArea" ADD VALUE IF NOT EXISTS 'GALLERY';

CREATE TABLE "GalleryImage" (
  "id" TEXT NOT NULL,
  "imageUrl" VARCHAR(1000) NOT NULL,
  "altText" VARCHAR(300) NOT NULL,
  "caption" VARCHAR(400),
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "consentVerifiedAt" TIMESTAMP(3),
  "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "GalleryImage_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "GalleryImage_status_sortOrder_idx" ON "GalleryImage"("status", "sortOrder");
