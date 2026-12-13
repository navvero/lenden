import { clsx } from "clsx";
import type { WalletProvider } from "~/generated/prisma/enums";
import { PROVIDER_NAMES } from "~/lib/wallets";

/** Provider colour as a background (badges, the strip on top of a chosen wallet). */
export const PROVIDER_BG: Record<WalletProvider, string> = {
  BKASH: "bg-provider-bkash text-on-primary",
  NAGAD: "bg-provider-nagad text-on-primary",
  ROCKET: "bg-provider-rocket text-on-primary",
  UPAY: "bg-provider-upay text-ink",
  CELLFIN: "bg-provider-cellfin text-on-primary",
  TAP: "bg-provider-tap text-on-primary",
  OKWALLET: "bg-provider-okwallet text-on-primary",
  IPAY: "bg-provider-ipay text-on-primary",
  PATHAOPAY: "bg-provider-pathaopay text-on-primary",
};

/** Provider colour square with its initial, or the wallet's own logo when it has one. */
export function ProviderBadge({ provider, logoUrl, size = "md", className }: { provider: WalletProvider; logoUrl?: string | null; size?: "sm" | "md" | "lg"; className?: string }) {
  const box = size === "sm" ? "size-7 text-caption" : size === "lg" ? "size-12 text-title-lg" : "size-10 text-title-sm";
  if (logoUrl) return <img src={logoUrl} alt={PROVIDER_NAMES[provider]} className={clsx(box, "shrink-0 rounded-md border border-hairline bg-canvas object-contain", className)} />;
  return (
    <span aria-label={PROVIDER_NAMES[provider]} className={clsx(box, "inline-flex shrink-0 items-center justify-center rounded-md font-extrabold", PROVIDER_BG[provider], className)}>
      {PROVIDER_NAMES[provider][0].toUpperCase()}
    </span>
  );
}

/** Small online/offline dot for a device. */
export function OnlineDot({ online, label }: { online: boolean; label: string }) {
  return (
    <span className="inline-flex items-center gap-xxs text-caption text-muted">
      <span className={clsx("size-2 rounded-full", online ? "bg-success" : "bg-muted-soft")} aria-hidden />
      {label}
    </span>
  );
}
