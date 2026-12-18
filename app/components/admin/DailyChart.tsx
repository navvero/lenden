import { clsx } from "clsx";
import { useState } from "react";
import { formatNumber, formatPrice, localizeDigits } from "~/lib/format";
import type { Locale } from "~/lib/i18n";

type Day = { day: string; count: number; amountMinor: number };

/** A round top for the axis: 1, 2 or 5 × 10ⁿ steps, four of them. */
function niceScale(maxTaka: number) {
  if (maxTaka <= 0) return { top: 1000, step: 250 };
  const rough = maxTaka / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough) ?? 10 * pow;
  return { top: step * Math.ceil(maxTaka / step), step };
}

/** Compact Taka for the axis with Indian grouping: 2,500 · 10K · 1.5L in English, ২,৫০০ · ১০ হা · ১.৫ লা in Bangla. */
function axisLabel(taka: number, locale: Locale) {
  const tag = locale === "bn" ? "bn-BD" : "en-IN";
  const text = taka < 10000 ? new Intl.NumberFormat("en-IN").format(taka) : new Intl.NumberFormat(tag, { notation: "compact", maximumFractionDigits: 1 }).format(taka);
  return localizeDigits(text, locale);
}

const dayLabel = (key: string, locale: Locale, long = false) =>
  new Intl.DateTimeFormat(locale === "bn" ? "bn-BD" : "en-GB", long ? { day: "numeric", month: "long", weekday: "short", timeZone: "UTC" } : { day: "numeric", timeZone: "UTC" }).format(new Date(`${key}T00:00:00Z`));

/**
 * Money received per day: one series, so no legend (the panel title names it). Bars are capped at
 * 24px with a 4px rounded top; hover or focus a day for its numbers. On the lacquer hero (`dark`)
 * the past days are quiet and today, the last bar, is chrome yellow.
 */
export function DailyChart({ days, locale, label, countLabel, tone = "light", height = "h-48" }: { days: Day[]; locale: Locale; label: string; countLabel: (n: number) => string; tone?: "light" | "dark"; height?: string }) {
  const dark = tone === "dark";
  const [active, setActive] = useState<number | null>(null);
  const { top, step } = niceScale(Math.max(...days.map((d) => d.amountMinor / 100)));
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const shown = active == null ? null : days[active];
  return (
    <figure>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-xs">
        <div className={clsx("relative text-right text-caption", height, dark ? "text-on-dark-soft" : "text-muted")} aria-hidden>
          {ticks.map((tick) => (
            <span key={tick} className="absolute right-0 -translate-y-1/2 whitespace-nowrap" style={{ bottom: `calc(${(tick / top) * 100}% - 0.75em)` }}>
              {axisLabel(tick, locale)}
            </span>
          ))}
          <span className="invisible">{axisLabel(top, locale)}</span>
        </div>
        <div className={clsx("relative", height)} role="group" aria-label={label}>
          {ticks.map((tick) => (
            <div key={tick} className={clsx("absolute inset-x-0 border-t", dark ? "border-surface-dark-elevated" : "border-hairline-soft")} style={{ bottom: `${(tick / top) * 100}%` }} aria-hidden />
          ))}
          <div className="absolute inset-0 flex items-end gap-[2px]">
            {days.map((d, i) => (
              <button
                key={d.day}
                type="button"
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                aria-label={`${dayLabel(d.day, locale, true)}: ${formatPrice(d.amountMinor, locale)}, ${countLabel(d.count)}`}
                className="group flex h-full flex-1 items-end justify-center outline-hidden"
              >
                <span
                  className={clsx(
                    "block w-full max-w-6 rounded-t-xs transition-opacity duration-150",
                    !d.amountMinor ? "bg-transparent" : dark ? (i === days.length - 1 ? "bg-accent" : "bg-on-dark-soft/45") : "bg-primary",
                    active != null && active !== i && "opacity-40",
                    "group-focus-visible:ring-2 group-focus-visible:ring-primary/40",
                  )}
                  style={{ height: d.amountMinor ? `max(2px, ${(d.amountMinor / 100 / top) * 100}%)` : 0 }}
                />
              </button>
            ))}
          </div>
          {shown ? (
            <div
              className={clsx("pointer-events-none absolute top-0 z-10 -translate-x-1/2 whitespace-nowrap rounded-md px-sm py-xs text-caption shadow-raised", dark ? "bg-canvas text-ink" : "bg-surface-dark text-on-dark")}
              style={{ left: `clamp(4.5rem, ${((active! + 0.5) / days.length) * 100}%, calc(100% - 4.5rem))` }}
            >
              <span className={clsx("block", dark ? "text-muted" : "text-on-dark-soft")}>{dayLabel(shown.day, locale, true)}</span>
              <span className="block text-title-sm">{formatPrice(shown.amountMinor, locale)}</span>
              <span className={clsx("block", dark ? "text-muted" : "text-on-dark-soft")}>{countLabel(shown.count)}</span>
            </div>
          ) : null}
        </div>
        <span />
        <div className={clsx("mt-xxs flex gap-[2px] text-center text-caption", dark ? "text-on-dark-soft" : "text-muted")} aria-hidden>
          {days.map((d, i) => (
            <span key={d.day} className="flex-1">
              {i % 2 === (days.length - 1) % 2 ? dayLabel(d.day, locale) : ""}
            </span>
          ))}
        </div>
      </div>
      <table className="sr-only">
        <caption>{label}</caption>
        <tbody>
          {days.map((d) => (
            <tr key={d.day}>
              <th scope="row">{dayLabel(d.day, locale, true)}</th>
              <td>{formatPrice(d.amountMinor, locale)}</td>
              <td>{formatNumber(d.count, locale)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
