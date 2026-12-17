import { clsx } from "clsx";
import { CheckCircle2, CircleAlert } from "lucide-react";
import { useEffect, useState } from "react";

type ToastData = { kind: "success" | "error"; message: string };

/** Bottom toast fed by a session flash message. */
export function Toast({ toast }: { toast: ToastData | null }) {
  const [visible, setVisible] = useState<ToastData | null>(toast);

  useEffect(() => {
    setVisible(toast);
    if (!toast) return;
    const timer = setTimeout(() => setVisible(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const Icon = visible?.kind === "success" ? CheckCircle2 : CircleAlert;
  // The live region stays mounted and only its content changes, so screen readers announce it.
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-lg z-50 flex justify-center px-md">
      {visible ? (
        <div className="pointer-events-auto flex max-w-[28rem] items-center gap-sm overflow-hidden rounded-lg bg-surface-dark p-md text-body-sm text-on-dark shadow-raised">
          <Icon className={clsx("size-5 shrink-0", visible.kind === "success" ? "text-primary-disabled" : "text-accent")} />
          {visible.message}
        </div>
      ) : null}
    </div>
  );
}
