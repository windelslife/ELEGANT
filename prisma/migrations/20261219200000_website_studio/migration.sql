ALTER TYPE "ContentStatus" ADD VALUE 'SCHEDULED';

CREATE TYPE "CmsArea" AS ENUM ('PAGES', 'MEDIA', 'POSTS', 'BRAND', 'NAVIGATION', 'SETTINGS', 'CAMPAIGNS');

ALTER TABLE "ContentPage"
  ADD COLUMN "scheduledAt" TIMESTAMP(3),
  ADD COLUMN "publishedSlug" VARCHAR(180),
  ADD COLUMN "publishedSnapshot" JSONB;
CREATE UNIQUE INDEX "ContentPage_publishedSlug_key" ON "ContentPage"("publishedSlug");
CREATE INDEX "ContentPage_status_scheduledAt_idx" ON "ContentPage"("status", "scheduledAt");
UPDATE "ContentPage"
SET "publishedSlug" = "slug",
    "publishedSnapshot" = jsonb_build_object('slug', "slug", 'title', "title", 'content', "content", 'metaTitle', "metaTitle", 'metaDescription', "metaDescription")
WHERE "status" = 'PUBLISHED' AND "publishedAt" IS NOT NULL;

ALTER TABLE "Story"
  ADD COLUMN "metaTitle" VARCHAR(180),
  ADD COLUMN "metaDescription" VARCHAR(320),
  ADD COLUMN "scheduledAt" TIMESTAMP(3);
CREATE INDEX "Story_status_scheduledAt_idx" ON "Story"("status", "scheduledAt");

CREATE TABLE "PostCategory" (
  "id" TEXT NOT NULL,
  "slug" VARCHAR(120) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PostCategory_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PostCategory_slug_key" ON "PostCategory"("slug");
CREATE UNIQUE INDEX "PostCategory_name_key" ON "PostCategory"("name");

CREATE TABLE "CmsPost" (
  "id" TEXT NOT NULL,
  "slug" VARCHAR(180) NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "excerpt" VARCHAR(400) NOT NULL,
  "body" TEXT NOT NULL,
  "imageUrl" VARCHAR(1000),
  "imageAlt" VARCHAR(300),
  "categoryId" TEXT,
  "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
  "metaTitle" VARCHAR(180),
  "metaDescription" VARCHAR(320),
  "scheduledAt" TIMESTAMP(3),
  "publishedSlug" VARCHAR(180),
  "publishedSnapshot" JSONB,
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CmsPost_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CmsPost_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "PostCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CmsPost_slug_key" ON "CmsPost"("slug");
CREATE UNIQUE INDEX "CmsPost_publishedSlug_key" ON "CmsPost"("publishedSlug");
CREATE INDEX "CmsPost_status_publishedAt_idx" ON "CmsPost"("status", "publishedAt");
CREATE INDEX "CmsPost_status_scheduledAt_idx" ON "CmsPost"("status", "scheduledAt");
CREATE INDEX "CmsPost_categoryId_status_idx" ON "CmsPost"("categoryId", "status");

CREATE TABLE "ContentRevision" (
  "id" TEXT NOT NULL,
  "entityType" VARCHAR(40) NOT NULL,
  "entityId" VARCHAR(32) NOT NULL,
  "version" INTEGER NOT NULL,
  "snapshot" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdById" TEXT,
  CONSTRAINT "ContentRevision_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ContentRevision_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ContentRevision_entityType_entityId_version_key" ON "ContentRevision"("entityType", "entityId", "version");
CREATE INDEX "ContentRevision_entityType_entityId_createdAt_idx" ON "ContentRevision"("entityType", "entityId", "createdAt");
CREATE INDEX "ContentRevision_createdById_createdAt_idx" ON "ContentRevision"("createdById", "createdAt");

CREATE TABLE "MediaAsset" (
  "id" TEXT NOT NULL,
  "storageKey" VARCHAR(80) NOT NULL,
  "originalName" VARCHAR(180) NOT NULL,
  "mimeType" VARCHAR(80) NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "altText" VARCHAR(300),
  "isPublic" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "uploadedById" TEXT,
  CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MediaAsset_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MediaAsset_storageKey_key" ON "MediaAsset"("storageKey");
CREATE INDEX "MediaAsset_isPublic_createdAt_idx" ON "MediaAsset"("isPublic", "createdAt");
CREATE INDEX "MediaAsset_uploadedById_createdAt_idx" ON "MediaAsset"("uploadedById", "createdAt");

CREATE TABLE "CmsPermissionGrant" (
  "id" TEXT NOT NULL,
  "adminUserId" TEXT NOT NULL,
  "area" "CmsArea" NOT NULL,
  "canEdit" BOOLEAN NOT NULL DEFAULT false,
  "canPublish" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CmsPermissionGrant_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CmsPermissionGrant_adminUserId_fkey" FOREIGN KEY ("adminUserId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CmsPermissionGrant_adminUserId_area_key" ON "CmsPermissionGrant"("adminUserId", "area");
CREATE INDEX "CmsPermissionGrant_area_canEdit_canPublish_idx" ON "CmsPermissionGrant"("area", "canEdit", "canPublish");
