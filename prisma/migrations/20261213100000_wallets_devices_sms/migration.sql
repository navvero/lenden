-- CreateEnum
CREATE TYPE "WalletProvider" AS ENUM ('BKASH', 'NAGAD', 'ROCKET', 'UPAY');

-- CreateEnum
CREATE TYPE "WalletType" AS ENUM ('PERSONAL', 'AGENT', 'MERCHANT');

-- CreateEnum
CREATE TYPE "SmsStatus" AS ENUM ('PARSED', 'IGNORED');

-- CreateTable
CREATE TABLE "Wallet" (
    "id" TEXT NOT NULL,
    "provider" "WalletProvider" NOT NULL,
    "type" "WalletType" NOT NULL DEFAULT 'PERSONAL',
    "number" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "logoUrl" TEXT,
    "instructionsBn" TEXT NOT NULL DEFAULT '',
    "instructionsEn" TEXT NOT NULL DEFAULT '',
    "minAmountMinor" INTEGER,
    "maxAmountMinor" INTEGER,
    "dailyLimitMinor" INTEGER,
    "deviceId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Wallet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Device" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "keyHash" TEXT,
    "keyPrefix" TEXT,
    "pairTokenHash" TEXT,
    "pairExpiresAt" TIMESTAMP(3),
    "pairedAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3),
    "battery" INTEGER,
    "appVersion" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WalletSms" (
    "id" TEXT NOT NULL,
    "deviceId" TEXT,
    "walletId" TEXT,
    "provider" "WalletProvider",
    "sender" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "status" "SmsStatus" NOT NULL,
    "amountMinor" INTEGER,
    "trxId" TEXT,
    "payerNumber" TEXT,
    "balanceMinor" INTEGER,
    "addedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalletSms_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Wallet_deviceId_idx" ON "Wallet"("deviceId");

-- CreateIndex
CREATE UNIQUE INDEX "Wallet_provider_number_key" ON "Wallet"("provider", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Device_keyHash_key" ON "Device"("keyHash");

-- CreateIndex
CREATE UNIQUE INDEX "Device_pairTokenHash_key" ON "Device"("pairTokenHash");

-- CreateIndex
CREATE INDEX "WalletSms_status_receivedAt_idx" ON "WalletSms"("status", "receivedAt");

-- CreateIndex
CREATE INDEX "WalletSms_receivedAt_idx" ON "WalletSms"("receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "WalletSms_provider_trxId_key" ON "WalletSms"("provider", "trxId");

-- AddForeignKey
ALTER TABLE "Wallet" ADD CONSTRAINT "Wallet_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletSms" ADD CONSTRAINT "WalletSms_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletSms" ADD CONSTRAINT "WalletSms_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletSms" ADD CONSTRAINT "WalletSms_addedById_fkey" FOREIGN KEY ("addedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

