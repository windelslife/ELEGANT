CREATE TABLE "SiteSetting" (
  "key" VARCHAR(100) NOT NULL,
  "value" JSONB NOT NULL,
  "description" VARCHAR(320),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "updatedById" TEXT,
  CONSTRAINT "SiteSetting_pkey" PRIMARY KEY ("key"),
  CONSTRAINT "SiteSetting_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "SiteSetting_updatedById_updatedAt_idx" ON "SiteSetting"("updatedById", "updatedAt");
