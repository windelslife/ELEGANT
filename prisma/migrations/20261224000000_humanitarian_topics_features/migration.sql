ALTER TABLE "CmsPost"
  ADD COLUMN "videoUrl" VARCHAR(1000),
  ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "showOnHomepage" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "CmsPost_sortOrder_publishedAt_idx" ON "CmsPost"("sortOrder", "publishedAt");
