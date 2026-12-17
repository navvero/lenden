import { clsx } from "clsx";
import { useT } from "~/lib/use-app";

/**
 * Where this installation's source code is published. The AGPL asks anyone who runs a modified
 * Lenden for other people to offer them its source: point this at your fork when you change it.
 */
const SOURCE_URL = "https://github.com/navvero/lenden";

/** The developer's credit and the source code link, shown on every page whatever the branding. */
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
      <span aria-hidden> · </span>
      <a href={SOURCE_URL} target="_blank" rel="noopener" className="underline-offset-4 hover:underline">
        {t.credit.source}
      </a>
    </p>
  );
}
