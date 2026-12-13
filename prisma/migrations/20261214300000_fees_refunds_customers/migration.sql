-- AlterEnum
ALTER TYPE "PaymentEventType" ADD VALUE 'REFUNDED';

-- AlterEnum
ALTER TYPE "PaymentStatus" ADD VALUE 'REFUNDED';

-- AlterTable
ALTER TABLE "PayMethod" ADD COLUMN     "feeBasisPoints" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "feeFixedMinor" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "customerId" TEXT,
ADD COLUMN     "feeMinor" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "refundedMinor" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Wallet" ADD COLUMN     "feeBasisPoints" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "feeFixedMinor" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "Refund" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "note" TEXT NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Refund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Customer" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "phone" TEXT,
    "email" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Refund_paymentId_idx" ON "Refund"("paymentId");

-- CreateIndex
CREATE INDEX "Refund_createdAt_idx" ON "Refund"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_phone_key" ON "Customer"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_email_key" ON "Customer"("email");

-- CreateIndex
CREATE INDEX "Customer_createdAt_idx" ON "Customer"("createdAt");

-- CreateIndex
CREATE INDEX "Payment_customerId_idx" ON "Payment"("customerId");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Customers from payments made before this migration: one per phone, then one per email
-- that has no phone; then link the payments to them.
INSERT INTO "Customer" ("id", "name", "phone", "updatedAt")
SELECT 'cus_' || md5(p."customerPhone"), COALESCE(MAX(p."customerName"), ''), p."customerPhone", CURRENT_TIMESTAMP
FROM "Payment" p
WHERE p."customerPhone" IS NOT NULL
GROUP BY p."customerPhone";

INSERT INTO "Customer" ("id", "name", "email", "updatedAt")
SELECT 'cus_' || md5(lower(p."customerEmail")), COALESCE(MAX(p."customerName"), ''), lower(p."customerEmail"), CURRENT_TIMESTAMP
FROM "Payment" p
WHERE p."customerPhone" IS NULL AND p."customerEmail" IS NOT NULL
GROUP BY lower(p."customerEmail");

UPDATE "Payment" p SET "customerId" = c."id" FROM "Customer" c WHERE p."customerPhone" IS NOT NULL AND c."phone" = p."customerPhone";
UPDATE "Payment" p SET "customerId" = c."id" FROM "Customer" c WHERE p."customerId" IS NULL AND p."customerEmail" IS NOT NULL AND c."email" = lower(p."customerEmail");
