import { clsx } from "clsx";
import { AlertTriangle } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ComponentProps, type MouseEvent, type ReactNode } from "react";
import { useT } from "~/lib/use-app";

export type ConfirmOptions = {
  title?: string;
  body?: ReactNode;
  confirmLabel?: string;
  /** "danger" for deletes, cancellations and anything that can't be undone. */
  tone?: "danger" | "primary";
};

type Ask = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<Ask | null>(null);

/** Hosts the one confirmation dialog the whole app shares. */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<{ options: ConfirmOptions; resolve: (ok: boolean) => void } | null>(null);

  const ask = useCallback<Ask>((options) => new Promise((resolve) => setState({ options, resolve })), []);

  useEffect(() => {
    const dialog = ref.current;
    if (state && dialog && !dialog.open) dialog.showModal();
  }, [state]);

  const finish = (ok: boolean) => {
    state?.resolve(ok);
    setState(null);
    if (ref.current?.open) ref.current.close();
  };

  const tone = state?.options.tone ?? "danger";
  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      <dialog
        ref={ref}
        onCancel={(e) => {
          e.preventDefault();
          finish(false);
        }}
        onClick={(e) => e.target === ref.current && finish(false)}
        aria-labelledby="confirm-title"
        className="m-auto w-[min(26rem,calc(100%-32px))] rounded-xl bg-canvas p-0 text-ink shadow-raised backdrop:bg-surface-dark/60"
      >
        {state ? (
          <div className="flex flex-col gap-md p-lg">
            <div className="flex items-start gap-sm">
              <span
                className={clsx(
                  "inline-flex size-10 shrink-0 items-center justify-center rounded-full",
                  tone === "danger" ? "bg-error-soft text-error" : "bg-primary-soft text-ink",
                )}
              >
                <AlertTriangle className="size-5" />
              </span>
              <div className="min-w-0 pt-1">
                <h2 id="confirm-title" className="text-title-md text-ink">
                  {state.options.title ?? t.confirm.title}
                </h2>
                {state.options.body ? <div className="mt-xxs text-body-sm text-muted">{state.options.body}</div> : null}
              </div>
            </div>
            <div className="flex justify-end gap-xs">
              <button
                type="button"
                autoFocus
                onClick={() => finish(false)}
                className="inline-flex h-10 items-center rounded-md border border-hairline bg-canvas px-md text-button text-ink hover:bg-surface-soft"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                onClick={() => finish(true)}
                className={clsx(
                  "inline-flex h-10 items-center rounded-md px-md text-button",
                  tone === "danger" ? "bg-error text-on-dark hover:opacity-90" : "bg-primary text-on-primary active:bg-primary-active",
                )}
              >
                {state.options.confirmLabel ?? t.confirm.ok}
              </button>
            </div>
          </div>
        ) : null}
      </dialog>
    </ConfirmContext.Provider>
  );
}

/** Ask the user to confirm; resolves true when they agree. */
export function useConfirm(): Ask {
  const ask = useContext(ConfirmContext);
  if (!ask) throw new Error("useConfirm must be used inside <ConfirmProvider>");
  return ask;
}

/**
 * A submit button that asks first. On "yes" it submits its own form with itself as the
 * submitter, so `name`/`value` (e.g. intent=delete) still reach the action.
 */
export function ConfirmButton({ confirm, onClick, ...props }: ComponentProps<"button"> & { confirm: ConfirmOptions }) {
  const ask = useConfirm();
  const handle = (e: MouseEvent<HTMLButtonElement>) => {
    onClick?.(e);
    if (e.defaultPrevented) return;
    e.preventDefault();
    const button = e.currentTarget;
    void ask(confirm).then((ok) => {
      if (!ok) return;
      if (button.type === "submit" || !button.type) button.form?.requestSubmit(button);
    });
  };
  return <button type="submit" {...props} onClick={handle} />;
}
