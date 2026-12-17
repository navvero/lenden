import { clsx } from "clsx";
import { useId } from "react";
import { monogram } from "~/lib/branding";
import { useBranding } from "~/lib/use-app";

/** Lenden's mark: a chrome-yellow "L" whose foot is an arrow (money moving) and a coin, on a lacquer tile with the provider stripe along its foot. Kept in step with `public/favicon.svg`. */
function LendenMark({ className }: { className?: string }) {
  const clip = useId();
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={className}>
      <clipPath id={clip}>
        <rect width="64" height="64" rx="16" />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <rect width="64" height="64" fill="#0F1F1C" />
        <rect y="54" width="16" height="10" fill="#E2136E" />
        <rect x="16" y="54" width="16" height="10" fill="#F4B400" />
        <rect x="32" y="54" width="16" height="10" fill="#0E8C87" />
        <rect x="48" y="54" width="16" height="10" fill="#8C3494" />
      </g>
      <path d="M20 10v22a8 8 0 0 0 8 8h12" fill="none" stroke="#F4B400" strokeWidth="8" strokeLinecap="round" />
      <path d="M35 32l8 8-8 8" fill="none" stroke="#F4B400" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="42" cy="17" r="7" fill="#F1EFE8" />
    </svg>
  );
}

/**
 * A customised brand without an icon: the first letter of its name on the brand colour, with the
 * providers' ribbon along its foot like Lenden's mark. Kept in step with `routes/brand-icon.tsx`.
 */
function MonogramMark({ name, className }: { name: string; className?: string }) {
  const clip = useId();
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={className}>
      <clipPath id={clip}>
        <rect width="64" height="64" rx="16" />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <rect width="64" height="64" fill="var(--color-primary)" />
        <rect y="54" width="16" height="10" fill="var(--color-provider-bkash)" />
        <rect x="16" y="54" width="16" height="10" fill="var(--color-provider-upay)" />
        <rect x="32" y="54" width="16" height="10" fill="var(--color-provider-ipay)" />
        <rect x="48" y="54" width="16" height="10" fill="var(--color-provider-rocket)" />
      </g>
      <text x="32" y="30" dominantBaseline="central" textAnchor="middle" fill="#FFFFFF" fontSize="32" fontWeight="800" fontFamily="var(--font-sans)">
        {monogram(name)}
      </text>
    </svg>
  );
}

/** The site's square mark: the icon from Settings → Branding; a monogram for a customised brand without one; else Lenden's. */
export function BrandMark({ className }: { className?: string }) {
  const { iconUrl, custom, name } = useBranding();
  if (iconUrl) return <img src={iconUrl} alt="" className={clsx("rounded-md object-contain", className)} />;
  return custom ? <MonogramMark name={name} className={className} /> : <LendenMark className={className} />;
}

/** The site's logo: the uploaded wide logo for this background, else mark + product name. */
export function BrandLogo({ tone = "light", className }: { tone?: "light" | "dark"; className?: string }) {
  const branding = useBranding();
  const logo = tone === "dark" ? branding.logoDarkUrl : branding.logoUrl;
  if (logo) return <img src={logo} alt={branding.name} className={clsx("h-8 w-auto max-w-[11rem] object-contain", className)} />;
  return (
    <span className={clsx("inline-flex min-w-0 items-center gap-xs", className)}>
      <BrandMark className="size-8 shrink-0" />
      <span className={clsx("truncate text-[23px] font-extrabold leading-none tracking-[-0.01em] [font-stretch:80%]", tone === "dark" ? "text-on-dark" : "text-ink")}>{branding.name}</span>
    </span>
  );
}
