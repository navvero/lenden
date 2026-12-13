import type { WalletProvider, WalletType } from "~/generated/prisma/enums";

export const PROVIDERS: WalletProvider[] = ["BKASH", "NAGAD", "ROCKET", "UPAY"];
export const WALLET_TYPES: WalletType[] = ["PERSONAL", "AGENT", "MERCHANT"];

/** Brand names stay the same in every language. */
export const PROVIDER_NAMES: Record<WalletProvider, string> = { BKASH: "bKash", NAGAD: "Nagad", ROCKET: "Rocket", UPAY: "Upay" };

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
