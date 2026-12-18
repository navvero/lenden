-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "priorPayableMinor" INTEGER,
ADD COLUMN     "priorPayableUntil" TIMESTAMP(3);

