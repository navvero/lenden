import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { useT } from "~/lib/use-app";

/**
 * A modal dialog on the native <dialog>: focus moves into it, Escape and a click on the backdrop
 * close it, the page behind is inert. Rendered while `open`; `onClose` must set it false.
 */
export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode }) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-labelledby={titleId}
      className="m-auto max-h-[calc(100dvh-32px)] w-[min(32rem,calc(100%-32px))] overflow-y-auto rounded-xl bg-canvas p-0 text-ink shadow-raised backdrop:bg-surface-dark/60"
    >
      {open ? (
        <div className="flex flex-col gap-md p-lg">
          <div className="flex items-start justify-between gap-sm">
            <h2 id={titleId} className="min-w-0 text-title-md text-ink">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label={t.nav.close}
              className="-mr-xs -mt-xs inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-surface-soft hover:text-ink"
            >
              <X className="size-5" />
            </button>
          </div>
          {children}
        </div>
      ) : null}
    </dialog>
  );
}
