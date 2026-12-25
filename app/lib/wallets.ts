import type { WalletProvider, WalletType } from "~/generated/prisma/enums";

export const PROVIDERS = ["BKASH", "NAGAD", "ROCKET", "UPAY", "CELLFIN", "TAP", "OKWALLET", "IPAY", "PATHAOPAY"] as const satisfies readonly WalletProvider[];
export const WALLET_TYPES: WalletType[] = ["PERSONAL", "AGENT", "MERCHANT"];

/** Brand names stay the same in every language. */
export const PROVIDER_NAMES: Record<WalletProvider, string> = {
  BKASH: "bKash",
  NAGAD: "Nagad",
  ROCKET: "Rocket",
  UPAY: "Upay",
  CELLFIN: "CellFin",
  TAP: "Tap",
  OKWALLET: "OK Wallet",
  IPAY: "iPay",
  PATHAOPAY: "Pathao Pay",
};

/** The provider as the API names it: "bkash", "okwallet", "pathaopay"… */
export const providerSlug = (provider: WalletProvider) => provider.toLowerCase();
export const PROVIDER_SLUGS = PROVIDERS.map(providerSlug) as [string, ...string[]];

/** "bKash Personal" stays as is; a label without the provider name gets it in front ("bKash · Shop"). */
export function walletName(wallet: { provider: WalletProvider; label: string }) {
  const name = PROVIDER_NAMES[wallet.provider];
  return wallet.label.toLowerCase().includes(name.toLowerCase()) ? wallet.label : `${name} · ${wallet.label}`;
}

/** The fee a wallet or bank/QR method adds for this amount: fixed poisha plus basis points, rounded up. */
export function feeFor(source: { feeFixedMinor: number; feeBasisPoints: number }, amountMinor: number) {
  return source.feeFixedMinor + Math.ceil((amountMinor * source.feeBasisPoints) / 10000);
}

/** What the payer owes: the amount plus the fee of the wallet or method they chose. */
export const dueMinor = (p: { amountMinor: number; feeMinor: number }) => p.amountMinor + p.feeMinor;

export type Money = { paidAmountMinor: number | null; amountMinor: number; feeMinor: number; refundedMinor: number };

/** What a paid payment brought in and kept: what arrived (or what was due, when paid without SMS) less refunds. */
export const received = (p: Money) => (p.paidAmountMinor ?? dueMinor(p)) - p.refundedMinor;

/** A device counts as online when it checked in within this window (the app sends a heartbeat every 5 minutes). */
const DEVICE_ONLINE_MS = 15 * 60 * 1000;

export function isOnline(lastSeenAt: string | Date | null | undefined, now = Date.now()) {
  return Boolean(lastSeenAt && now - new Date(lastSeenAt).getTime() < DEVICE_ONLINE_MS);
}
