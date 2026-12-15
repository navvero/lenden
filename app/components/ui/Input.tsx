import { clsx } from "clsx";
import { Eye, EyeOff } from "lucide-react";
import { useId, useState, type ComponentProps } from "react";
import { useT } from "~/lib/use-app";

type InputProps = ComponentProps<"input"> & { label: string; error?: string; hint?: string };

/** Text field with label, hint and error. Password fields get a show/hide toggle. */
export function Input({ label, error, hint, className, id, type, ...props }: InputProps) {
  const t = useT();
  const autoId = useId();
  const [revealed, setRevealed] = useState(false);
  const inputId = id ?? autoId;
  const describedBy = error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined;
  const secret = type === "password";
  return (
    <div className={clsx("flex flex-col gap-xxs", className)}>
      <label htmlFor={inputId} className="text-caption font-semibold text-body-strong">
        {label}
      </label>
      <div className="relative">
        <input
          id={inputId}
          type={secret && revealed ? "text" : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={clsx(
            "h-12 w-full rounded-md border bg-canvas px-3.5 text-body-md text-ink outline-hidden transition-shadow hover:border-ink/25",
            "placeholder:text-muted-soft focus:border-primary focus:ring-[3px] focus:ring-primary/20",
            error ? "border-error" : "border-hairline",
            secret && "pr-11",
          )}
          {...props}
        />
        {secret ? (
          <button
            type="button"
            onClick={() => setRevealed((v) => !v)}
            aria-label={revealed ? t.common.hidePassword : t.common.showPassword}
            aria-pressed={revealed}
            aria-controls={inputId}
            disabled={props.disabled}
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-muted transition-colors hover:text-ink focus-visible:text-ink focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-primary/20 disabled:opacity-50"
          >
            {revealed ? <EyeOff className="size-[18px]" aria-hidden /> : <Eye className="size-[18px]" aria-hidden />}
          </button>
        ) : null}
      </div>
      {error ? (
        <p id={`${inputId}-error`} className="text-caption text-error">
          {error}
        </p>
      ) : hint ? (
        <p id={`${inputId}-hint`} className="text-caption text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
