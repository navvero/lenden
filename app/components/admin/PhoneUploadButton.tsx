import { clsx } from "clsx";
import { CircleCheck, Loader2, RefreshCw, Smartphone, X } from "lucide-react";
import QRCode from "qrcode";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatNumber } from "~/lib/format";
import { interpolate } from "~/lib/i18n";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";

export type PhoneMedia = { id: string; url: string; fileName: string };
type Session = { token: string; url: string };

/**
 * "Upload from phone": shows a QR code for a one-time link. Photos sent from the phone land in
 * the media library, and `onReceived` gets each new batch while the dialog stays open, so the
 * phone and this screen stay in sync.
 */
export function PhoneUploadButton({ onReceived, className }: { onReceived: (media: PhoneMedia[]) => void; className?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={clsx(
          "inline-flex h-10 items-center gap-xs whitespace-nowrap rounded-md border border-hairline bg-canvas px-md text-button text-ink hover:bg-surface-soft",
          className,
        )}
      >
        <Smartphone className="size-4" /> {t.phoneUpload.button}
      </button>
      {open ? <PhoneUploadDialog onClose={() => setOpen(false)} onReceived={onReceived} /> : null}
    </>
  );
}

function PhoneUploadDialog({ onClose, onReceived }: { onClose: () => void; onReceived: (media: PhoneMedia[]) => void }) {
  const t = useT();
  const locale = useLocale();
  const lp = useLocalePath();
  const p = t.phoneUpload;
  const ref = useRef<HTMLDialogElement>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [received, setReceived] = useState(0);
  const seen = useRef(new Set<string>());
  const sessionRef = useRef<Session | null>(null);
  const onReceivedRef = useRef(onReceived);
  onReceivedRef.current = onReceived;
  const endpoint = lp("/admin/media/phone");

  const close = useCallback(
    (token?: string) => {
      if (!token) return;
      const body = new FormData();
      body.set("intent", "close");
      body.set("token", token);
      void fetch(endpoint, { method: "POST", body, credentials: "same-origin" });
    },
    [endpoint],
  );

  const start = useCallback(async () => {
    close(sessionRef.current?.token);
    setSession(null);
    setQr(null);
    setError(null);
    try {
      const body = new FormData();
      body.set("intent", "create");
      const res = await fetch(endpoint, { method: "POST", body, credentials: "same-origin", headers: { accept: "application/json" } });
      const json = (await res.json()) as Partial<Session>;
      if (!res.ok || !json.token || !json.url) throw new Error(p.failed);
      const next = { token: json.token, url: json.url };
      sessionRef.current = next;
      setSession(next);
      setQr(await QRCode.toDataURL(next.url, { margin: 1, width: 240, color: { dark: "#0F1F1C", light: "#FFFFFF" } }));
    } catch {
      setError(p.failed);
    }
  }, [close, endpoint, p.failed]);

  useEffect(() => {
    ref.current?.showModal();
    void start();
    return () => close(sessionRef.current?.token);
    // Start once when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll for photos the phone has sent.
  useEffect(() => {
    if (!session) return;
    let stopped = false;
    const poll = async () => {
      try {
        const res = await fetch(`${endpoint}?token=${encodeURIComponent(session.token)}`, { credentials: "same-origin", headers: { accept: "application/json" } });
        const status = (await res.json()) as { open: boolean; media: PhoneMedia[] };
        if (stopped) return;
        const fresh = status.media.filter((m) => !seen.current.has(m.id));
        if (fresh.length) {
          fresh.forEach((m) => seen.current.add(m.id));
          setReceived(seen.current.size);
          onReceivedRef.current(fresh);
        }
        if (!status.open) {
          stopped = true;
          setError(p.expired);
        }
      } catch {
        // Try again on the next tick.
      }
    };
    const id = window.setInterval(() => void poll(), 2000);
    return () => {
      stopped = true;
      window.clearInterval(id);
    };
  }, [session, endpoint, p.expired]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      aria-labelledby="phone-upload-title"
      className="m-auto w-[min(26rem,calc(100%-32px))] rounded-xl bg-canvas p-0 text-ink backdrop:bg-surface-dark/60"
    >
      <div className="flex flex-col gap-md p-lg">
        <div className="flex items-start justify-between gap-sm">
          <h2 id="phone-upload-title" className="text-title-lg">
            {p.title}
          </h2>
          <button type="button" onClick={() => ref.current?.close()} aria-label={t.nav.close} className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-hairline">
            <X className="size-4" />
          </button>
        </div>
        <p className="text-body-sm text-body">{p.scan}</p>
        <div className="flex min-h-[248px] items-center justify-center rounded-lg bg-surface-soft">
          {qr ? <img src={qr} alt="" width={240} height={240} className="rounded-md" /> : error ? null : <Loader2 className="size-6 animate-spin text-muted" />}
        </div>
        {session ? (
          <p className="break-all text-caption text-muted">
            {p.orOpen}{" "}
            <a href={session.url} target="_blank" rel="noreferrer" className="text-primary underline">
              {session.url}
            </a>
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-md border border-error/40 px-md py-sm text-body-sm text-error">
            {error}
          </p>
        ) : session ? (
          <p role="status" className="flex items-center gap-xs text-body-sm text-ink">
            {received ? <CircleCheck className="size-4 text-success" /> : <Loader2 className="size-4 animate-spin text-muted" />}
            {received ? interpolate(p.received, { count: formatNumber(received, locale) }) : p.waiting}
          </p>
        ) : null}
        <div className="flex justify-end gap-xs">
          <button type="button" onClick={() => void start()} className="inline-flex h-10 items-center gap-xs rounded-md px-md text-button text-ink hover:bg-surface-soft">
            <RefreshCw className="size-4" /> {p.newCode}
          </button>
          <button type="button" onClick={() => ref.current?.close()} className="inline-flex h-10 items-center rounded-md bg-primary px-md text-button text-on-primary active:bg-primary-active">
            {p.done}
          </button>
        </div>
      </div>
    </dialog>
  );
}
