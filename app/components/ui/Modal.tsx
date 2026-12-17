import { clsx } from "clsx";
import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { useT } from "~/lib/use-app";

/**
 * A modal dialog on the native <dialog>: focus moves into it, Escape and a click on the backdrop
 * close it, the page behind is inert. Rendered while `open`; `onClose` must set it false.
 * `md` is a 32rem card; `lg` is a 60rem panel of fixed height whose body scrolls between a ruled
 * header and footer (the media library).
 */
export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: "md" | "lg";
}) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const lg = size === "lg";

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
      className={clsx(
        "m-auto rounded-xl bg-canvas p-0 text-ink shadow-raised backdrop:bg-surface-dark/60",
        lg ? "h-[min(44rem,calc(100dvh-32px))] w-[min(60rem,calc(100%-32px))]" : "max-h-[calc(100dvh-32px)] w-[min(32rem,calc(100%-32px))] overflow-y-auto",
      )}
    >
      {open ? (
        <div className={lg ? "flex h-full flex-col" : "flex flex-col gap-md p-lg"}>
          <div className={clsx("flex items-start justify-between gap-sm", lg && "border-b border-hairline px-lg py-md")}>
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
          {lg ? <div className="flex min-h-0 flex-1 flex-col">{children}</div> : children}
          {footer ? <div className={clsx("flex justify-end gap-xs", lg && "border-t border-hairline px-lg py-sm")}>{footer}</div> : null}
        </div>
      ) : null}
    </dialog>
  );
}
