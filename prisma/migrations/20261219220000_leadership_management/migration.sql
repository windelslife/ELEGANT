ALTER TYPE "CmsArea" ADD VALUE IF NOT EXISTS 'LEADERSHIP';

CREATE TABLE "CmsLeadershipCategory" (
  "id" TEXT NOT NULL,
  "slug" VARCHAR(80) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "description" VARCHAR(500),
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CmsLeadershipCategory_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CmsLeadershipCategory_slug_key" ON "CmsLeadershipCategory"("slug");
CREATE INDEX "CmsLeadershipCategory_sortOrder_name_idx" ON "CmsLeadershipCategory"("sortOrder", "name");

INSERT INTO "CmsLeadershipCategory" ("id", "slug", "name", "description", "sortOrder", "createdAt", "updatedAt") VALUES
  ('category-founders-executive', 'founders-executive', 'Founder & Executive Leadership', 'Founders and appointed executive leaders.', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('category-board-trustees', 'board-trustees', 'Board of Trustees / Directors', 'Governance and board appointments.', 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('category-advisory-board', 'advisory-board', 'Advisory Board', 'Approved advisors and subject-matter leaders.', 20, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('category-executive-management', 'executive-management', 'Executive Management', 'Appointed executive and senior management.', 30, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('category-department-heads', 'department-heads', 'Department Heads', 'Leaders of approved departments.', 40, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('category-regional-leadership', 'regional-leadership', 'Regional Leadership', 'Appointed regional leaders.', 50, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('category-programme-leadership', 'programme-leadership', 'Programme Leadership', 'Appointed programme leaders.', 60, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('category-volunteers', 'volunteers', 'Volunteers', 'Verified volunteer roles and profiles.', 70, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('category-team-members', 'team-members', 'Our Dedicated Team', 'Staff and other team members.', 80, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('category-other', 'other', 'Other Approved Team Members', 'Other formally appointed or approved team profiles.', 90, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

CREATE TABLE "CmsTeamMember" (
  "id" TEXT NOT NULL,
  "slug" VARCHAR(180) NOT NULL,
  "fullName" VARCHAR(160) NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "category" VARCHAR(80) NOT NULL,
  "categoryName" VARCHAR(120) NOT NULL,
  "categoryOrder" INTEGER NOT NULL DEFAULT 0,
  "department" VARCHAR(120),
  "summary" VARCHAR(500) NOT NULL,
  "biography" TEXT NOT NULL,
  "portraitUrl" VARCHAR(1000),
  "qualifications" TEXT,
  "experience" TEXT,
  "responsibilities" TEXT,
  "expertise" TEXT,
  "achievements" TEXT,
  "linkedinUrl" VARCHAR(1000),
  "publicEmail" VARCHAR(254),
  "socialLinks" JSONB,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "isEnabled" BOOLEAN NOT NULL DEFAULT true,
  "featuredOnHomepage" BOOLEAN NOT NULL DEFAULT false,
  "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
  "publishedSnapshot" JSONB,
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CmsTeamMember_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CmsTeamMember_category_fkey" FOREIGN KEY ("category") REFERENCES "CmsLeadershipCategory"("slug") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CmsTeamMember_slug_key" ON "CmsTeamMember"("slug");
CREATE INDEX "CmsTeamMember_status_categoryOrder_sortOrder_idx" ON "CmsTeamMember"("status", "categoryOrder", "sortOrder");
CREATE INDEX "CmsTeamMember_status_featuredOnHomepage_isEnabled_idx" ON "CmsTeamMember"("status", "featuredOnHomepage", "isEnabled");

CREATE TABLE "CmsLeadershipShowcase" (
  "id" VARCHAR(40) NOT NULL DEFAULT 'homepage',
  "eyebrow" VARCHAR(80) NOT NULL,
  "headline" VARCHAR(180) NOT NULL,
  "description" TEXT NOT NULL,
  "direction" VARCHAR(8) NOT NULL DEFAULT 'LEFT',
  "speedSeconds" INTEGER NOT NULL DEFAULT 32,
  "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
  "publishedSnapshot" JSONB,
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CmsLeadershipShowcase_pkey" PRIMARY KEY ("id")
);

INSERT INTO "CmsLeadershipShowcase" (
  "id", "eyebrow", "headline", "description", "direction", "speedSeconds", "status",
  "publishedSnapshot", "publishedAt", "createdAt", "updatedAt"
) VALUES (
  'homepage',
  'MEET THE PEOPLE BEHIND THE VISION',
  'Leadership Driven by Purpose. People United by Impact.',
  'Behind every meaningful change is a team of passionate individuals committed to making a difference. Meet the leadership and dedicated people driving the mission of Elegant Vision Foundation & Charity.',
  'LEFT',
  32,
  'PUBLISHED',
  jsonb_build_object(
    'eyebrow', 'MEET THE PEOPLE BEHIND THE VISION',
    'headline', 'Leadership Driven by Purpose. People United by Impact.',
    'description', 'Behind every meaningful change is a team of passionate individuals committed to making a difference. Meet the leadership and dedicated people driving the mission of Elegant Vision Foundation & Charity.',
    'direction', 'LEFT',
    'speedSeconds', 32
  ),
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
);
