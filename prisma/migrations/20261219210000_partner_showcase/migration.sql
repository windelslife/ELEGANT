ALTER TYPE "CmsArea" ADD VALUE IF NOT EXISTS 'PARTNERS';

CREATE TABLE "CmsPartner" (
  "id" TEXT NOT NULL,
  "name" VARCHAR(160) NOT NULL,
  "description" VARCHAR(1000),
  "websiteUrl" VARCHAR(1000),
  "logoUrl" VARCHAR(1000),
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "isEnabled" BOOLEAN NOT NULL DEFAULT true,
  "showOnHomepage" BOOLEAN NOT NULL DEFAULT true,
  "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
  "publishedSnapshot" JSONB,
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CmsPartner_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CmsPartner_status_sortOrder_idx" ON "CmsPartner"("status", "sortOrder");
CREATE INDEX "CmsPartner_status_showOnHomepage_isEnabled_idx" ON "CmsPartner"("status", "showOnHomepage", "isEnabled");

CREATE TABLE "CmsPartnerShowcase" (
  "id" VARCHAR(40) NOT NULL DEFAULT 'homepage',
  "eyebrow" VARCHAR(80) NOT NULL,
  "headline" VARCHAR(180) NOT NULL,
  "description" TEXT NOT NULL,
  "direction" VARCHAR(8) NOT NULL DEFAULT 'LEFT',
  "speedSeconds" INTEGER NOT NULL DEFAULT 32,
  "layout" VARCHAR(12) NOT NULL DEFAULT 'CAROUSEL',
  "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
  "publishedSnapshot" JSONB,
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CmsPartnerShowcase_pkey" PRIMARY KEY ("id")
);

INSERT INTO "CmsPartnerShowcase" (
  "id", "eyebrow", "headline", "description", "direction", "speedSeconds", "layout", "status",
  "publishedSnapshot", "publishedAt", "createdAt", "updatedAt"
) VALUES (
  'homepage',
  'PARTNERS IN PURPOSE',
  'Together, We Create a Greater Impact.',
  'EVFC works alongside organizations, institutions, businesses, and individuals who share our commitment to transforming lives, empowering communities, and building a brighter future.',
  'LEFT',
  32,
  'CAROUSEL',
  'PUBLISHED',
  jsonb_build_object(
    'eyebrow', 'PARTNERS IN PURPOSE',
    'headline', 'Together, We Create a Greater Impact.',
    'description', 'EVFC works alongside organizations, institutions, businesses, and individuals who share our commitment to transforming lives, empowering communities, and building a brighter future.',
    'direction', 'LEFT',
    'speedSeconds', 32,
    'layout', 'CAROUSEL'
  ),
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
);
