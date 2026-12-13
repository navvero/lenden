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

/** A device counts as online when it checked in within this window (the app sends a heartbeat every 5 minutes). */
const DEVICE_ONLINE_MS = 15 * 60 * 1000;

export function isOnline(lastSeenAt: string | Date | null | undefined, now = Date.now()) {
  return Boolean(lastSeenAt && now - new Date(lastSeenAt).getTime() < DEVICE_ONLINE_MS);
}
