import { clsx } from "clsx";
import { useBranding } from "~/lib/use-app";

/** Lenden's mark: an "L" whose foot is an arrow (money moving) and a coin, on a green tile. Kept in step with `public/favicon.svg`. */
export function LendenMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={className}>
      <rect width="64" height="64" rx="16" fill="#12805C" />
      <path d="M20 12v24a8 8 0 0 0 8 8h12" fill="none" stroke="#FFFFFF" strokeWidth="8" strokeLinecap="round" />
      <path d="M35 36l8 8-8 8" fill="none" stroke="#FFFFFF" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="40" cy="20" r="8" fill="#E0A526" />
    </svg>
  );
}

/** The site's square mark: the icon from Settings → Branding, else Lenden's. */
export function BrandMark({ className }: { className?: string }) {
  const { iconUrl } = useBranding();
  return iconUrl ? <img src={iconUrl} alt="" className={clsx("rounded-md object-contain", className)} /> : <LendenMark className={className} />;
}

/** The site's logo: the uploaded wide logo for this background, else mark + product name. */
export function BrandLogo({ tone = "light", className }: { tone?: "light" | "dark"; className?: string }) {
  const branding = useBranding();
  const logo = tone === "dark" ? branding.logoDarkUrl : branding.logoUrl;
  if (logo) return <img src={logo} alt={branding.name} className={clsx("h-8 w-auto max-w-[11rem] object-contain", className)} />;
  return (
    <span className={clsx("inline-flex min-w-0 items-center gap-xs", className)}>
      <BrandMark className="size-8 shrink-0" />
      <span className={clsx("truncate text-[19px] font-extrabold leading-none tracking-[-0.02em]", tone === "dark" ? "text-on-dark" : "text-ink")}>{branding.name}</span>
    </span>
  );
}
