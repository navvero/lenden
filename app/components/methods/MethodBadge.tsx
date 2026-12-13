import { clsx } from "clsx";
import { Landmark, QrCode } from "lucide-react";
import type { MethodKind } from "~/generated/prisma/enums";

/** Ink square with a bank or QR icon, or the method's own logo when it has one. */
export function MethodBadge({ kind, logoUrl, label, size = "md" }: { kind: MethodKind; logoUrl?: string | null; label: string; size?: "sm" | "md" | "lg" }) {
  const box = size === "sm" ? "size-7" : size === "lg" ? "size-12" : "size-10";
  if (logoUrl) return <img src={logoUrl} alt={label} className={clsx(box, "shrink-0 rounded-md border border-hairline bg-canvas object-contain")} />;
  const Icon = kind === "QR" ? QrCode : Landmark;
  return (
    <span aria-label={label} className={clsx(box, "inline-flex shrink-0 items-center justify-center rounded-md bg-ink text-on-dark")}>
      <Icon className={size === "sm" ? "size-4" : size === "lg" ? "size-6" : "size-5"} aria-hidden />
    </span>
  );
}
