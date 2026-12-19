-- AlterTable
ALTER TABLE "AdminUser" ADD COLUMN "mfaSecret" VARCHAR(512);

-- CreateTable
CREATE TABLE "AdminMfaChallenge" (
    "id" TEXT NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "adminUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "consumedAt" TIMESTAMP(3),

    CONSTRAINT "AdminMfaChallenge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AdminMfaChallenge_tokenHash_key" ON "AdminMfaChallenge"("tokenHash");

-- CreateIndex
CREATE INDEX "AdminMfaChallenge_adminUserId_expiresAt_idx" ON "AdminMfaChallenge"("adminUserId", "expiresAt");

-- CreateIndex
CREATE INDEX "AdminMfaChallenge_expiresAt_idx" ON "AdminMfaChallenge"("expiresAt");

-- AddForeignKey
ALTER TABLE "AdminMfaChallenge" ADD CONSTRAINT "AdminMfaChallenge_adminUserId_fkey" FOREIGN KEY ("adminUserId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
