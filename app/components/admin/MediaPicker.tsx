import { clsx } from "clsx";
import { Check, ImagePlus, ImageUp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { interpolate } from "~/lib/i18n";
import { PhoneUploadButton } from "./PhoneUploadButton";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";
import { formatNumber } from "~/lib/format";

type MediaItem = { id: string; url: string; fileName: string };
type MediaList = { media: MediaItem[]; accept: string; configured: boolean };
type UploadResult = { error: string | null; uploaded?: string[] };

/**
 * Opens the media library in a dialog. People can pick existing files or upload new ones
 * (which land in the library too), then `onPick` gets the chosen files. With `single`, one file
 * is picked and the dialog closes straight away.
 */
export function MediaPicker({
  onPick,
  busy,
  single,
  label,
}: {
  onPick: (items: MediaItem[]) => void;
  busy?: boolean;
  single?: boolean;
  label?: string;
}) {
  const t = useT();
  const lp = useLocalePath();
  const locale = useLocale();
  const ref = useRef<HTMLDialogElement>(null);
  const list = useFetcher<MediaList>();
  const uploader = useFetcher<UploadResult>();
  const [selected, setSelected] = useState<string[]>([]);
  const [q, setQ] = useState("");

  const load = (query = q) => list.load(lp(`/admin/media${query ? `?q=${encodeURIComponent(query)}` : ""}`));

  const open = () => {
    setSelected([]);
    ref.current?.showModal();
    load("");
  };
  const close = () => ref.current?.close();

  // New uploads are added to the library and pre-selected.
  useEffect(() => {
    const ids = uploader.data?.uploaded;
    if (uploader.state === "idle" && ids?.length) {
      setSelected((s) => [...new Set([...ids, ...s])]);
      load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploader.state, uploader.data]);

  const pickedItems = (ids: string[]) => ids.map((id) => (list.data?.media ?? []).find((m) => m.id === id)).filter((m): m is MediaItem => Boolean(m));
  const toggle = (id: string) => {
    if (single) {
      onPick(pickedItems([id]));
      close();
      return;
    }
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  };

  const upload = (files: FileList | null) => {
    if (!files?.length) return;
    const body = new FormData();
    body.set("intent", "upload");
    for (const f of Array.from(files)) body.append("files", f);
    uploader.submit(body, { method: "post", action: lp("/admin/media"), encType: "multipart/form-data" });
  };

  const items = list.data?.media ?? [];
  return (
    <>
      <button
        type="button"
        onClick={open}
        disabled={busy}
        className="inline-flex h-9 items-center gap-xxs rounded-md bg-primary px-3 text-caption font-semibold text-on-primary active:bg-primary-active disabled:opacity-50"
      >
        <ImagePlus className="size-3.5" /> {label ?? t.admin.media.pick}
      </button>
      <dialog
        ref={ref}
        onClick={(e) => e.target === ref.current && close()}
        aria-labelledby="media-picker-title"
        className="m-auto h-[min(44rem,calc(100dvh-32px))] w-[min(60rem,calc(100%-32px))] rounded-xl bg-canvas p-0 text-ink backdrop:bg-surface-dark/60"
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between gap-sm border-b border-hairline px-lg py-md">
            <h2 id="media-picker-title" className="text-title-lg">
              {t.admin.media.pickTitle}
            </h2>
            <button type="button" onClick={close} aria-label={t.nav.close} className="inline-flex size-9 items-center justify-center rounded-full border border-hairline">
              <X className="size-4" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-sm px-lg py-sm">
            <input
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                load(e.target.value);
              }}
              placeholder={t.admin.search}
              aria-label={t.admin.search}
              className="h-10 min-w-0 flex-1 rounded-md border border-hairline bg-canvas px-3 text-body-sm outline-hidden focus:border-primary"
            />
            <label
              className={clsx(
                "inline-flex h-10 cursor-pointer items-center gap-xs rounded-md border border-hairline bg-canvas px-md text-button text-ink hover:bg-surface-soft",
                (uploader.state !== "idle" || list.data?.configured === false) && "pointer-events-none opacity-50",
              )}
            >
              <ImageUp className="size-4" /> {uploader.state !== "idle" ? t.common.loading : t.admin.media.upload}
              <input type="file" multiple accept={list.data?.accept} className="sr-only" onChange={(e) => upload(e.currentTarget.files)} />
            </label>
            <PhoneUploadButton
              onReceived={(media) => {
                if (single && media[0]) {
                  onPick([media[0]]);
                  close();
                  return;
                }
                setSelected((s) => [...new Set([...media.map((m) => m.id), ...s])]);
                load();
              }}
            />
          </div>
          {uploader.data?.error ? <p className="mx-lg mb-xs text-caption text-error">{uploader.data.error}</p> : null}
          <div className="min-h-0 flex-1 overflow-y-auto px-lg pb-md">
            {items.length ? (
              <ul className="grid grid-cols-3 gap-sm sm:grid-cols-4 lg:grid-cols-6">
                {items.map((m) => {
                  const on = selected.includes(m.id);
                  return (
                    <li key={m.id}>
                      <button
                        type="button"
                        onClick={() => toggle(m.id)}
                        aria-pressed={on}
                        title={m.fileName}
                        className={clsx(
                          "relative block aspect-square w-full overflow-hidden rounded-lg border-2 bg-surface-card",
                          on ? "border-primary" : "border-transparent hover:border-hairline",
                        )}
                      >
                        <img src={m.url} alt={m.fileName} loading="lazy" className="size-full object-cover" />
                        {on ? (
                          <span className="absolute right-1 top-1 inline-flex size-6 items-center justify-center rounded-full bg-primary text-on-primary">
                            <Check className="size-4" />
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="py-xxl text-center text-body-sm text-muted">{list.state === "loading" ? t.common.loading : t.admin.media.empty}</p>
            )}
          </div>
          <div className="flex justify-end gap-xs border-t border-hairline px-lg py-sm">
            <button type="button" onClick={close} className="inline-flex h-10 items-center rounded-md border border-hairline bg-canvas px-md text-button text-ink hover:bg-surface-soft">
              {t.common.cancel}
            </button>
            {single ? null : (
            <button
              type="button"
              disabled={!selected.length}
              onClick={() => {
                onPick(pickedItems(selected));
                close();
              }}
              className="inline-flex h-10 items-center rounded-md bg-primary px-lg text-button text-on-primary active:bg-primary-active disabled:opacity-50"
            >
              {interpolate(t.admin.media.addSelected, { count: formatNumber(selected.length, locale) })}
            </button>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
