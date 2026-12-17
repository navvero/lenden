import { isRouteErrorResponse, useRouteError } from "react-router";
import { ButtonLink } from "~/components/ui/Button";
import { formatNumber } from "~/lib/format";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";
import { PublicShell } from "./PublicShell";
import signpost from "../../../public/illustrations/lost-signpost.svg?raw";

function ErrorContent({ status }: { status: number }) {
  const t = useT();
  const lp = useLocalePath();
  const locale = useLocale();
  const title = status === 404 ? t.errors.notFoundTitle : status === 403 ? t.errors.forbiddenTitle : t.errors.serverTitle;
  const body = status === 404 ? t.errors.notFoundBody : status === 403 ? t.errors.forbiddenBody : t.errors.serverBody;
  return (
    <section className="container-content grid flex-1 items-center gap-xxl py-xxl md:grid-cols-2">
      <title>{`${title} · ${t.brand.name}`}</title>
      <div className="flex flex-col items-start gap-md">
        <span className="text-display-lg text-primary">{formatNumber(status, locale)}</span>
        <h1 className="text-display-md">{title}</h1>
        <p className="max-w-[28rem] text-body-md">{body}</p>
        <ButtonLink to={lp("/")}>{t.errors.backHome}</ButtonLink>
      </div>
      {/* Inlined so its accent follows the brand (the SVG reads --hl-accent / --hl-accent-tint). */}
      <span
        aria-hidden
        className="mx-auto block w-full max-w-[24rem] [--hl-accent-tint:var(--color-primary-soft)] [--hl-accent:var(--color-primary)] [&>svg]:h-auto [&>svg]:w-full"
        dangerouslySetInnerHTML={{ __html: signpost }}
      />
    </section>
  );
}

/** Root error boundary. */
export function ErrorBoundary() {
  const error = useRouteError();
  const status = isRouteErrorResponse(error) ? error.status : 500;
  if (import.meta.env.DEV && !isRouteErrorResponse(error)) console.error(error);
  return (
    <PublicShell>
      <ErrorContent status={status} />
    </PublicShell>
  );
}
