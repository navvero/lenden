-- CreateEnum
CREATE TYPE "QrMode" AS ENUM ('STATIC', 'DYNAMIC');

-- DropIndex
DROP INDEX "Payment_methodId_idx";

-- AlterTable
ALTER TABLE "PayMethod" ADD COLUMN     "qrMode" "QrMode" NOT NULL DEFAULT 'STATIC',
ADD COLUMN     "qrPayload" TEXT,
ADD COLUMN     "smsSender" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "WalletSms" ADD COLUMN     "dedupeKey" TEXT,
ADD COLUMN     "methodId" TEXT;

-- CreateIndex
CREATE INDEX "Payment_methodId_status_payableMinor_idx" ON "Payment"("methodId", "status", "payableMinor");

-- CreateIndex
CREATE UNIQUE INDEX "WalletSms_dedupeKey_key" ON "WalletSms"("dedupeKey");

-- AddForeignKey
ALTER TABLE "WalletSms" ADD CONSTRAINT "WalletSms_methodId_fkey" FOREIGN KEY ("methodId") REFERENCES "PayMethod"("id") ON DELETE SET NULL ON UPDATE CASCADE;

