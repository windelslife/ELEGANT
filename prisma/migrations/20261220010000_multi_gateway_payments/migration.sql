ALTER TYPE "DonationStatus" ADD VALUE IF NOT EXISTS 'PARTIALLY_REFUNDED';

ALTER TABLE "Donation" ADD COLUMN "receiptNumber" TEXT;
ALTER TABLE "Donation" ADD COLUMN "refundedAmountMinor" BIGINT;
CREATE UNIQUE INDEX "Donation_receiptNumber_key" ON "Donation"("receiptNumber");

CREATE TABLE "PaymentGatewayConfig" (
  "provider" "PaymentProvider" NOT NULL,
  "isEnabled" BOOLEAN NOT NULL DEFAULT false,
  "allowedCurrencies" VARCHAR(120),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PaymentGatewayConfig_pkey" PRIMARY KEY ("provider")
);
