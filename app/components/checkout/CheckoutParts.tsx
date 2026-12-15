import { clsx } from "clsx";
import { Check, Clock } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { CopyButton } from "~/components/ui/CopyButton";
import { formatPrice, localizeDigits } from "~/lib/format";
import { interpolate } from "~/lib/i18n";
import { useLocale, useT } from "~/lib/use-app";

/**
 * Building blocks of the payer's checkout (`routes/pay.tsx`): the order summary on top, the step
 * indicator, method tiles, the chosen method's header, the send-money details and the live status.
 */

/** What is being paid for, how much, the fee once a method is chosen, and the time left: a lacquer ticket with the provider stripe along its foot. */
export function OrderSummary({
  description,
  amountMinor,
  feeMinor,
  countdown,
  publicId,
}: {
  description: string;
  amountMinor: number;
  feeMinor: number | null;
  countdown: string | null;
  publicId: string;
}) {
  const t = useT();
  const c = t.checkout;
  const locale = useLocale();
  return (
    <div className="relative overflow-hidden rounded-xl bg-surface-dark px-md pb-lg pt-md text-on-dark shadow-raised sm:px-lg sm:pt-lg">
      <div className="flex items-start justify-between gap-sm">
        <p className="text-caption font-semibold text-on-dark-soft">{c.amountDue}</p>
        {countdown ? (
          <span className="inline-flex shrink-0 items-center gap-xxs rounded-pill bg-surface-dark-elevated px-sm py-xxs text-caption font-semibold text-on-dark tabular-nums" title={c.timeLeftHint}>
            <Clock className="size-3.5 text-accent" aria-hidden /> {localizeDigits(countdown, locale)}
          </span>
        ) : null}
      </div>
      <p className="mt-xxs text-display-lg text-accent tabular-nums">{formatPrice(amountMinor + (feeMinor ?? 0), locale)}</p>
      {description ? <p className="mt-xxs line-clamp-2 text-body-md text-on-dark">{description}</p> : null}
      {feeMinor ? (
        <dl className="mt-sm grid gap-xxs border-t border-surface-dark-elevated pt-sm text-caption">
          <div className="flex justify-between gap-sm">
            <dt className="text-on-dark-soft">{c.subtotal}</dt>
            <dd className="text-on-dark tabular-nums">{formatPrice(amountMinor, locale)}</dd>
          </div>
          <div className="flex justify-between gap-sm">
            <dt className="text-on-dark-soft">{c.fee}</dt>
            <dd className="text-on-dark tabular-nums">{formatPrice(feeMinor, locale)}</dd>
          </div>
        </dl>
      ) : null}
      <p className="mt-sm flex flex-wrap items-center gap-x-xs border-t border-surface-dark-elevated pt-xs text-caption text-on-dark-soft">
        {c.paymentId} <span className="text-code text-on-dark">{publicId}</span>
      </p>
      <div className="absolute inset-x-0 bottom-0 h-1.5 bg-stripe" aria-hidden />
    </div>
  );
}

/** Method → Details → Pay: done steps ticked in the action colour, the current one in chrome yellow (the only place it marks a step). */
export function StepIndicator({ current }: { current: 0 | 1 | 2 }) {
  const t = useT();
  const locale = useLocale();
  const steps = [t.checkout.flow.choose, t.checkout.flow.details, t.checkout.flow.pay];
  return (
    <ol className="flex items-center gap-xs" aria-label={t.checkout.flow.label}>
      {steps.map((label, i) => (
        <li key={label} className="flex flex-1 items-center gap-xs" aria-current={i === current ? "step" : undefined}>
          <span
            className={clsx(
              "inline-flex size-7 shrink-0 items-center justify-center rounded-full text-caption font-bold transition-colors",
              i < current ? "bg-primary text-on-primary" : i === current ? "bg-accent text-ink ring-4 ring-accent-soft" : "border border-hairline bg-canvas text-muted",
            )}
          >
            {i < current ? <Check className="size-4" aria-hidden /> : localizeDigits(String(i + 1), locale)}
          </span>
          <span className={clsx("truncate text-caption", i === current ? "font-bold text-ink" : i < current ? "font-semibold text-body" : "text-muted")}>{label}</span>
          {i < steps.length - 1 ? <span className={clsx("h-0.5 flex-1 rounded-pill", i < current ? "bg-primary" : "bg-hairline")} aria-hidden /> : null}
        </li>
      ))}
    </ol>
  );
}

/** One payment method in the picker grid. */
export function MethodTile({ to, badge, name, caption, feeMinor }: { to: string; badge: ReactNode; name: string; caption: string; feeMinor: number }) {
  const t = useT();
  const locale = useLocale();
  return (
    <Link
      to={to}
      replace
      preventScrollReset
      className="group flex h-full flex-col items-center gap-xs rounded-lg border border-hairline bg-canvas p-sm pt-md text-center shadow-subtle transition-[transform,box-shadow,border-color] duration-200 ease-out hover:-translate-y-0.5 hover:border-ink/20 hover:shadow-raised focus-visible:border-primary active:translate-y-0"
    >
      {badge}
      <span className="block text-title-sm leading-tight text-ink">{name}</span>
      <span className="block text-caption leading-snug text-muted">{caption}</span>
      {feeMinor ? <span className="mt-auto rounded-pill bg-surface-card px-xs text-caption font-semibold text-body">{interpolate(t.checkout.feeShort, { fee: formatPrice(feeMinor, locale) })}</span> : null}
    </Link>
  );
}

/** The chosen method on top of steps 2 and 3, in its colour, with a way back to the picker. */
export function ChosenHeader({ badge, name, caption, stripClass, changeTo }: { badge: ReactNode; name: string; caption: string; stripClass: string; changeTo: string | null }) {
  const t = useT();
  return (
    <div>
      <div className={clsx("h-1.5", stripClass)} aria-hidden />
      <div className="flex items-center gap-sm border-b border-hairline-soft px-md py-sm sm:px-lg">
        {badge}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-title-sm text-ink">{name}</span>
          <span className="block truncate text-caption text-muted">{caption}</span>
        </span>
        {changeTo ? (
          <Link to={changeTo} replace preventScrollReset className="shrink-0 text-caption font-semibold text-primary hover:underline">
            {t.checkout.change}
          </Link>
        ) : null}
      </div>
    </div>
  );
}

/** A value the payer types into their wallet app, with a copy button. */
export function CopyRow({ label, value, display, emphasis }: { label: string; value: string; display: string; emphasis?: boolean }) {
  return (
    <div className={clsx("flex items-center justify-between gap-sm rounded-lg px-md py-sm", emphasis ? "border-2 border-accent bg-accent-soft" : "border border-hairline bg-surface-soft")}>
      <span className="min-w-0">
        <span className={clsx("block text-caption", emphasis ? "font-semibold text-accent-ink" : "text-muted")}>{label}</span>
        <span className="block truncate text-display-sm tabular-nums text-ink">{display}</span>
      </span>
      <CopyButton value={value} />
    </div>
  );
}

/** Numbered steps (the wallet's own instructions replace these when it has them). */
export function NumberedSteps({ steps }: { steps: string[] }) {
  const locale = useLocale();
  return (
    <ol className="grid gap-xs">
      {steps.map((step, i) => (
        <li key={i} className="flex gap-sm text-body-sm text-body">
          <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-dark text-caption font-bold text-accent">{localizeDigits(String(i + 1), locale)}</span>
          <span className="pt-[2px]">{step}</span>
        </li>
      ))}
    </ol>
  );
}

/** "Waiting for your payment": a calm pulse while the page checks every few seconds. */
export function LiveStatus({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  const t = useT();
  return (
    <div className="rounded-lg border border-dashed border-accent-ink/40 bg-accent-soft/60 p-md" role="status" aria-live="polite">
      <div className="flex items-start gap-sm">
        <span className="relative mt-[5px] flex size-3 shrink-0" aria-hidden>
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent opacity-70 motion-reduce:animate-none" />
          <span className="relative inline-flex size-3 rounded-full bg-accent" />
        </span>
        <span className="min-w-0">
          <span className="block text-title-sm text-ink">{title}</span>
          <span className="mt-xxs block text-body-sm text-body">{body}</span>
          <span className="mt-xxs block text-caption text-muted">{t.checkout.checking}</span>
        </span>
      </div>
      {children ? <div className="mt-sm flex flex-wrap gap-x-md gap-y-xs border-t border-dashed border-accent-ink/30 pt-sm">{children}</div> : null}
    </div>
  );
}

/** A small text button under a step (switch to TrxID, wrong number…). */
export function TextAction({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="text-caption font-semibold text-primary hover:underline">
      {children}
    </button>
  );
}
