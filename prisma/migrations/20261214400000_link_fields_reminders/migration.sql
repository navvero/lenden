-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "lastRemindedAt" TIMESTAMP(3),
ADD COLUMN     "remindersSent" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "answers" JSONB;

-- AlterTable
ALTER TABLE "PaymentLink" ADD COLUMN     "fields" JSONB NOT NULL DEFAULT '[]';

