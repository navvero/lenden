-- CreateEnum
CREATE TYPE "MethodKind" AS ENUM ('BANK', 'QR');

-- AlterEnum
ALTER TYPE "PaymentEventType" ADD VALUE 'PROOF_SUBMITTED';
ALTER TYPE "PaymentEventType" ADD VALUE 'REJECTED';

-- AlterEnum
ALTER TYPE "PaymentStatus" ADD VALUE 'REVIEW';

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "methodId" TEXT,
ADD COLUMN     "reviewNote" TEXT,
ADD COLUMN     "submission" JSONB,
ADD COLUMN     "submittedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PayMethod" (
    "id" TEXT NOT NULL,
    "kind" "MethodKind" NOT NULL DEFAULT 'BANK',
    "label" TEXT NOT NULL,
    "logoUrl" TEXT,
    "qrUrl" TEXT,
    "bankName" TEXT NOT NULL DEFAULT '',
    "accountName" TEXT NOT NULL DEFAULT '',
    "accountNumber" TEXT NOT NULL DEFAULT '',
    "branch" TEXT NOT NULL DEFAULT '',
    "routingNumber" TEXT NOT NULL DEFAULT '',
    "swift" TEXT NOT NULL DEFAULT '',
    "instructionsBn" TEXT NOT NULL DEFAULT '',
    "instructionsEn" TEXT NOT NULL DEFAULT '',
    "fields" JSONB NOT NULL DEFAULT '[]',
    "minAmountMinor" INTEGER,
    "maxAmountMinor" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayMethod_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Payment_methodId_idx" ON "Payment"("methodId");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_methodId_fkey" FOREIGN KEY ("methodId") REFERENCES "PayMethod"("id") ON DELETE SET NULL ON UPDATE CASCADE;

