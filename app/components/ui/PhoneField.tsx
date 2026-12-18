import { clsx } from "clsx";
import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { asciiDigits, joinPhone, nationalPart, PHONE_COUNTRY } from "~/lib/phone";
import { useT } from "~/lib/use-app";

type PhoneFieldProps = {
  label: string;
  /** Name of the hidden input that carries the E.164 value (e.g. +8801712345678). */
  name?: string;
  defaultValue?: string | null;
  error?: string;
  hint?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  /** Called with the E.164 value on every change, for fields kept in component state. */
  onValueChange?: (value: string) => void;
  onBlur?: () => void;
  size?: "md" | "sm";
};

/**
 * Country code + national number. The country select always shows Bangladesh (+880)
 * and is disabled; the joined value is submitted in a hidden input.
 */
export function PhoneField({ label, name, defaultValue, error, hint, required, disabled, className, onValueChange, onBlur, size = "md" }: PhoneFieldProps) {
  const id = useId();
  const t = useT();
  const [national, setNational] = useState(() => nationalPart(defaultValue));
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const height = size === "md" ? "h-12" : "h-10";

  return (
    <div className={clsx("flex min-w-0 flex-col gap-xxs", className)}>
      <label htmlFor={`${id}-number`} className="text-caption font-semibold text-body-strong">
        {label}
      </label>
      <div
        className={clsx(
          "flex overflow-hidden rounded-md border bg-canvas transition-shadow",
          "focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/20",
          error ? "border-error" : "border-hairline",
          disabled && "opacity-60",
        )}
      >
        <div className="relative shrink-0 border-r border-hairline bg-surface-soft">
          <label htmlFor={`${id}-country`} className="sr-only">
            {t.auth.phoneCountry}
          </label>
          <select
            id={`${id}-country`}
            value={PHONE_COUNTRY.code}
            disabled
            className={clsx(height, "w-[6.5rem] cursor-not-allowed appearance-none bg-transparent pl-3 pr-7 text-body-md text-ink tabular-nums opacity-100")}
          >
            <option value={PHONE_COUNTRY.code}>
              {PHONE_COUNTRY.code} {PHONE_COUNTRY.dial}
            </option>
          </select>
          <ChevronDown aria-hidden className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-soft" />
        </div>
        <input
          id={`${id}-number`}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          placeholder="1XXXXXXXXX"
          value={national}
          disabled={disabled}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onBlur={onBlur}
          onChange={(e) => {
            const next = asciiDigits(e.target.value).replace(/[^\d\s-]/g, "").slice(0, 14);
            setNational(next);
            onValueChange?.(joinPhone(next));
          }}
          className={clsx(height, "w-0 min-w-0 flex-1 bg-transparent px-3.5 text-body-md text-ink tabular-nums outline-hidden placeholder:text-muted-soft disabled:cursor-not-allowed")}
        />
      </div>
      {name ? <input type="hidden" name={name} value={joinPhone(national)} /> : null}
      {error ? (
        <p id={`${id}-error`} className="text-caption text-error">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-caption text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
