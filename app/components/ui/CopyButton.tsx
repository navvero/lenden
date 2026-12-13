import { clsx } from "clsx";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { useT } from "~/lib/use-app";

/** Copies `value` and says so for a moment. */
export function CopyButton({ value, label, className }: { value: string; label?: string; className?: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
      className={clsx(
        "inline-flex h-9 shrink-0 items-center gap-xxs rounded-md border border-hairline bg-canvas px-3 text-caption font-semibold text-ink hover:bg-surface-soft",
        className,
      )}
    >
      {done ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />} {done ? t.common.copied : (label ?? t.common.copy)}
    </button>
  );
}
