import { X } from "lucide-react";
import { useState } from "react";
import { useT } from "~/lib/use-app";
import { MediaPicker } from "./MediaPicker";

/** An image URL saved in a form, chosen from (or uploaded to) the media library. */
export function MediaUrlField({
  label,
  name,
  defaultValue,
  hint,
  className,
  onChange,
}: {
  label: string;
  name: string;
  defaultValue?: string | null;
  hint?: string;
  className?: string;
  /** The chosen image's URL ("" once removed), for forms whose other parts depend on it. */
  onChange?: (url: string) => void;
}) {
  const t = useT();
  const [url, setStoredUrl] = useState(defaultValue ?? "");
  const setUrl = (next: string) => {
    setStoredUrl(next);
    onChange?.(next);
  };
  return (
    <div className={className}>
      <p className="text-caption text-body-strong">{label}</p>
      <input type="hidden" name={name} value={url} />
      <div className="mt-xxs flex flex-wrap items-center gap-sm">
        {url ? (
          <span className="relative block h-20 w-36 overflow-hidden rounded-md border border-hairline bg-surface-card">
            <img src={url} alt="" className="size-full object-cover" />
            <button
              type="button"
              onClick={() => setUrl("")}
              aria-label={t.admin.delete}
              className="absolute right-1 top-1 inline-flex size-7 items-center justify-center rounded-full bg-surface-dark/80 text-on-dark"
            >
              <X className="size-3.5" />
            </button>
          </span>
        ) : null}
        <MediaPicker single label={url ? t.admin.media.change : t.admin.media.choose} onPick={(items) => items[0] && setUrl(items[0].url)} />
      </div>
      {hint ? <p className="mt-xxs text-caption text-muted">{hint}</p> : null}
    </div>
  );
}
