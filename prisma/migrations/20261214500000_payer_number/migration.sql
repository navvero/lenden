-- AlterEnum
ALTER TYPE "PaymentEventType" ADD VALUE 'PAYER_SUBMITTED';

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "submittedPayer" TEXT;

-- AlterTable
ALTER TABLE "Wallet" ADD COLUMN     "matchByPayer" BOOLEAN NOT NULL DEFAULT true;

-- CreateIndex
CREATE INDEX "Payment_walletId_submittedPayer_idx" ON "Payment"("walletId", "submittedPayer");

