import { clsx } from "clsx";

/** The Lenden mark: two opposite arrows (money in, money out) on a green tile. */
export function LendenMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={className}>
      <rect width="64" height="64" rx="14" fill="#12805C" />
      <path d="M20 24h24l-6-6M44 40H20l6 6" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Horizontal lockup: mark + name. */
export function Wordmark({ tone = "light", className }: { tone?: "light" | "dark"; className?: string }) {
  return (
    <span className={clsx("inline-flex items-center gap-xs", className)}>
      <LendenMark className="size-8 shrink-0" />
      <span className={clsx("text-[19px] font-extrabold leading-none tracking-[-0.02em]", tone === "dark" ? "text-on-dark" : "text-ink")}>Lenden</span>
    </span>
  );
}
