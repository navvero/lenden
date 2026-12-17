-- Optional QR image of the wallet (from the wallet app), shown at checkout for payers to scan.
ALTER TABLE "Wallet" ADD COLUMN "qrUrl" TEXT;
