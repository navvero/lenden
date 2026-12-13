-- AlterEnum
ALTER TYPE "PaymentEventType" ADD VALUE 'SMS_CONFIRMED';

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "awaitingSms" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "payableMinor" INTEGER,
ADD COLUMN     "smsLateAlertedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Wallet" ADD COLUMN     "balanceCheck" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "balanceMinor" INTEGER,
ADD COLUMN     "exactAmount" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "smartMaxMinor" INTEGER,
ADD COLUMN     "smartMaxOpen" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "smartVerify" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "WalletSms" ADD COLUMN     "expectedBalanceMinor" INTEGER,
ADD COLUMN     "needsReview" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "Payment_walletId_status_payableMinor_idx" ON "Payment"("walletId", "status", "payableMinor");

-- CreateIndex
CREATE INDEX "Payment_walletId_awaitingSms_idx" ON "Payment"("walletId", "awaitingSms");

-- CreateIndex
CREATE INDEX "WalletSms_walletId_needsReview_idx" ON "WalletSms"("walletId", "needsReview");

