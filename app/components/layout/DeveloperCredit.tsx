import { clsx } from "clsx";
import { useT } from "~/lib/use-app";

/** The developer's credit, shown on every page whatever the branding. */
export function DeveloperCredit({ tone = "light", className }: { tone?: "light" | "dark"; className?: string }) {
  const t = useT();
  return (
    <p className={clsx("text-caption", tone === "dark" ? "text-on-dark-soft" : "text-muted", className)}>
      {t.credit.before}
      <a
        href="https://navvero.com"
        target="_blank"
        rel="noopener"
        className={clsx("font-semibold underline-offset-4 hover:underline", tone === "dark" ? "text-on-dark" : "text-ink")}
      >
        Navvero
      </a>
      {t.credit.after}
    </p>
  );
}
