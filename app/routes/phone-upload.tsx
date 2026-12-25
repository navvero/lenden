import { CircleCheck, ImageUp, Smartphone } from "lucide-react";
import { metaT } from "~/lib/meta";
import { useEffect, useRef, useState } from "react";
import { data, useFetcher } from "react-router";
import type { Route } from "./+types/phone-upload";
import { BrandLogo } from "~/components/brand/Brand";
import { DeveloperCredit } from "~/components/layout/DeveloperCredit";
import { formatNumber } from "~/lib/format";
import { getDictionary, interpolate } from "~/lib/i18n";
import { createMedia, MEDIA_ACCEPT, MEDIA_MAX_BYTES } from "~/lib/media.server";
import { findOpenSession, PHONE_UPLOAD_MAX_FILES } from "~/lib/phone-upload.server";
import { requireLocale } from "~/lib/route.server";
import { useLocale, useT } from "~/lib/use-app";
import { useUploadQueue } from "~/lib/use-upload-queue";

/** Opened on a phone from the QR code. No sign-in: the long random token is the key. */
export async function loader({ params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  const session = await findOpenSession(params.token);
  return {
    locale,
    open: Boolean(session),
    sent: session?._count.media ?? 0,
    accept: MEDIA_ACCEPT,
    maxMb: MEDIA_MAX_BYTES / 1024 / 1024,
    maxFiles: PHONE_UPLOAD_MAX_FILES,
  };
}

type Result = { ok: boolean; error: string | null; uploaded: { id: string; url: string }[] };

export async function action({ request, params }: Route.ActionArgs) {
  const locale = requireLocale(params);
  const t = getDictionary(locale);
  const session = await findOpenSession(params.token);
  if (!session) return data<Result>({ ok: false, error: t.phoneUpload.expired, uploaded: [] }, { status: 410 });
  const room = PHONE_UPLOAD_MAX_FILES - session._count.media;
  const files = (await request.formData()).getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return data<Result>({ ok: false, error: t.admin.media.noFiles, uploaded: [] }, { status: 400 });
  if (room <= 0) return data<Result>({ ok: false, error: t.phoneUpload.full, uploaded: [] }, { status: 400 });
  const uploaded: Result["uploaded"] = [];
  const failed: string[] = [];
  for (const file of files.slice(0, room)) {
    const result = await createMedia(file, session.userId, session.id);
    if (result.ok) uploaded.push({ id: result.media.id, url: result.media.url });
    else failed.push(file.name);
  }
  // Past the code's limit nothing more is taken: say which photos didn't go, never drop them quietly.
  const skipped = files.slice(room).map((f) => f.name);
  const error =
    [failed.length ? interpolate(t.phoneUpload.someFailed, { names: failed.join(", ") }) : "", skipped.length ? interpolate(t.phoneUpload.overLimit, { names: skipped.join(", "), max: formatNumber(PHONE_UPLOAD_MAX_FILES, locale) }) : ""]
      .filter(Boolean)
      .join(" ") || null;
  return data<Result>({ ok: uploaded.length > 0, error, uploaded }, { status: uploaded.length ? 200 : 400 });
}

export const meta: Route.MetaFunction = ({ matches }) => [
  { title: metaT(matches).phoneUpload.pageTitle },
  { name: "robots", content: "noindex" },
];

export default function PhoneUpload({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const p = t.phoneUpload;
  const fetcher = useFetcher<Result>();
  const input = useRef<HTMLInputElement>(null);
  const [sent, setSent] = useState<{ id: string; url: string }[]>([]);
  const uploads = useUploadQueue(fetcher, (files) => {
    const body = new FormData();
    for (const f of files) body.append("files", f);
    fetcher.submit(body, { method: "post", encType: "multipart/form-data" });
  });
  const busy = uploads.busy;

  useEffect(() => {
    const uploaded = fetcher.data?.uploaded;
    if (fetcher.state === "idle" && uploaded?.length) setSent((s) => [...uploaded, ...s]);
  }, [fetcher.state, fetcher.data]);

  const send = (files: FileList | null) => {
    uploads.add(files);
    if (input.current) input.current.value = "";
  };

  // Files sent before this page was opened (e.g. after a reload), plus the ones sent here.
  const [before] = useState(loaderData.sent);
  const total = before + sent.length;
  return (
    <div className="flex min-h-dvh flex-col bg-surface-soft">
      <header className="flex h-16 items-center px-md">
        <BrandLogo />
      </header>
      <main className="flex flex-1 justify-center px-md pb-xxl pt-md">
        <section className="w-full max-w-[28rem] rounded-xl border border-hairline bg-canvas p-lg">
          <Smartphone className="size-7 text-primary" aria-hidden />
          <h1 className="mt-sm text-display-sm text-ink">{p.pageTitle}</h1>
          {!loaderData.open || fetcher.data?.error === p.expired ? (
            <p role="alert" className="mt-md rounded-md bg-surface-card p-md text-body-sm text-error">
              {p.expired}
            </p>
          ) : (
            <>
              <p className="mt-xs text-body-md text-body">{p.pageIntro}</p>
              {total >= loaderData.maxFiles ? (
                <p role="status" className="mt-md rounded-md bg-surface-card p-md text-body-sm text-ink">
                  {p.full}
                </p>
              ) : (
              <label
                className={`mt-md flex min-h-40 cursor-pointer flex-col items-center justify-center gap-xs rounded-lg border-2 border-dashed px-md py-lg text-center ${busy ? "border-primary bg-primary/10" : "border-hairline bg-surface-soft hover:border-primary"}`}
              >
                <ImageUp className="size-8 text-ink" aria-hidden />
                <span className="text-title-md text-ink">{busy ? p.sending : p.choose}</span>
                <span className="text-caption text-muted">{interpolate(p.limits, { mb: formatNumber(loaderData.maxMb, locale) })}</span>
                <input ref={input} type="file" multiple accept={loaderData.accept} disabled={busy} className="sr-only" onChange={(e) => send(e.currentTarget.files)} />
              </label>
              )}
              {uploads.error ? (
                <p role="alert" className="mt-sm text-body-sm text-error">
                  {uploads.error}
                </p>
              ) : null}
              {total ? (
                <p role="status" className="mt-md flex items-center gap-xs text-body-sm text-ink">
                  <CircleCheck className="size-5 shrink-0 text-success" aria-hidden />
                  {interpolate(total >= loaderData.maxFiles ? p.sentAll : p.sent, { count: formatNumber(total, locale) })}
                </p>
              ) : null}
              {sent.length ? (
                <ul className="mt-sm grid grid-cols-4 gap-xs">
                  {sent.map((m) => (
                    <li key={m.id} className="aspect-square overflow-hidden rounded-md bg-surface-card">
                      <img src={m.url} alt="" className="size-full object-cover" />
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
        </section>
      </main>
      <footer className="flex justify-center px-md pb-lg">
        <DeveloperCredit />
      </footer>
    </div>
  );
}
