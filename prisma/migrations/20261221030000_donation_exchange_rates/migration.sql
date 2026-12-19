-- AlterTable
ALTER TABLE "Donation" ADD COLUMN "exchangeRate" DECIMAL(20,10);
ALTER TABLE "Donation" ADD COLUMN "exchangeRateAt" TIMESTAMP(3);
ALTER TABLE "Donation" ADD COLUMN "reportingCurrency" VARCHAR(3);
ALTER TABLE "Donation" ADD COLUMN "reportingAmountMinor" BIGINT;
