import { clsx } from "clsx";
import { Check as CheckIcon, Copy, ImageUp, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { data, Form, Link, useNavigation, useRevalidator, useSearchParams, useSubmit } from "react-router";
import { z } from "zod";
import type { Route } from "./+types/media";
import { PhoneUploadButton } from "~/components/admin/PhoneUploadButton";
import { PageHeader, Pager, Pill, SearchBox, tone } from "~/components/admin/ui";
import { useConfirm } from "~/components/ui/Confirm";
import type { Prisma } from "~/generated/prisma/client";
import { okToast, requireStaff } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { formatBytes, formatDate, formatNumber } from "~/lib/format";
import { getDictionary, interpolate } from "~/lib/i18n";
import { createMedia, deleteMedia, MEDIA_ACCEPT, MEDIA_MAX_BYTES, mediaUsageMap, type MediaUploadError } from "~/lib/media.server";
import { metaT, pageMeta } from "~/lib/meta";
import { requireLocale } from "~/lib/route.server";
import { storageConfigured } from "~/lib/storage.server";
import { useTimeZone } from "~/lib/timezone-context";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";

const PAGE_SIZE = 48;

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireStaff(request);
  const url = new URL(request.url);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const unused = url.searchParams.get("unused") === "1";
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
  const where: Prisma.MediaWhereInput = {
    ...(q ? { fileName: { contains: q, mode: "insensitive" } } : {}),
  };
  // "Not used" comes from mediaUsageMap (it also looks inside settings and text), so it is worked out
  // over the whole library first and paginated after; otherwise pages would come out half empty.
  let items;
  let total;
  if (unused) {
    const all = await db.media.findMany({ where, orderBy: { createdAt: "desc" } });
    const allUsage = await mediaUsageMap(all.map((m) => m.url), locale);
    const free = all.filter((m) => !(allUsage.get(m.url) ?? []).length);
    total = free.length;
    items = free.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  } else {
    [items, total] = await Promise.all([db.media.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }), db.media.count({ where })]);
  }
  const usage = await mediaUsageMap(items.map((m) => m.url), locale);
  return {
    locale,
    configured: storageConfigured(),
    page,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    total,
    maxMb: MEDIA_MAX_BYTES / 1024 / 1024,
    accept: MEDIA_ACCEPT,
    media: items.map((m) => ({
      id: m.id,
      url: m.url,
      fileName: m.fileName,
      sizeBytes: m.sizeBytes,
      createdAt: m.createdAt.toISOString(),
      usedIn: (usage.get(m.url) ?? []).map((p) => ({ id: p.key, name: p.label })),
    })),
  };
}

type MediaActionData = { error: string | null; uploaded?: string[] };

const mediaAction = z.object({ intent: z.enum(["upload", "delete"]), id: z.string().max(40).optional(), force: z.literal("1").optional() });

export async function action({ request, params }: Route.ActionArgs) {
  const locale = requireLocale(params);
  const t = getDictionary(locale);
  const user = await requireStaff(request);
  const form = await request.formData();
  const fields = mediaAction.safeParse({ intent: form.get("intent"), id: form.get("id") ?? undefined, force: form.get("force") ?? undefined });
  if (!fields.success) return data<MediaActionData>({ error: t.errors.invalid }, { status: 400 });
  const { intent } = fields.data;
  const uploadErrors: Record<MediaUploadError, string> = { type: t.admin.media.badType, size: t.admin.media.tooBig, storage: t.admin.media.storageError };

  if (intent === "upload") {
    const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) return data<MediaActionData>({ error: t.admin.media.noFiles }, { status: 400 });
    const uploaded: string[] = [];
    const failed: string[] = [];
    for (const file of files.slice(0, 20)) {
      const result = await createMedia(file, user.id);
      if (result.ok) uploaded.push(result.media.id);
      else failed.push(`${file.name}: ${uploadErrors[result.error]}`);
    }
    if (!uploaded.length) return data<MediaActionData>({ error: failed.join(" · ") }, { status: 400 });
    return okToast(request, interpolate(t.admin.media.uploaded, { count: formatNumber(uploaded.length, locale) }), { error: failed.length ? failed.join(" · ") : null, uploaded });
  }

  if (intent === "delete") {
    // Deleting a file that wallets, methods, apps or settings still use is an admin decision.
    const force = fields.data.force === "1";
    if (force && user.role !== "ADMIN") return data<MediaActionData>({ error: t.admin.users.adminOnly }, { status: 403 });
    const result = await deleteMedia(fields.data.id ?? "", force, locale);
    if (!result.ok) {
      if ("usage" in result && result.usage) return data<MediaActionData>({ error: t.admin.media.inUse }, { status: 409 });
      return data<MediaActionData>({ error: t.admin.media.storageError }, { status: 502 });
    }
    return okToast(request, t.admin.deleted, { error: null });
  }
  return data<MediaActionData>({ error: t.errors.invalid }, { status: 400 });
}

export const meta: Route.MetaFunction = ({ matches }) => pageMeta(matches, metaT(matches).admin.nav.media);

export default function AdminMedia({ loaderData, actionData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const timeZone = useTimeZone();
  const lp = useLocalePath();
  const ask = useConfirm();
  const submit = useSubmit();
  const revalidator = useRevalidator();
  const [params] = useSearchParams();
  const busy = useNavigation().state === "submitting";
  const uploadForm = useRef<HTMLFormElement>(null);
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const unused = params.get("unused") === "1";

  const remove = async (m: (typeof loaderData.media)[number]) => {
    const used = m.usedIn.length > 0;
    const ok = await ask({
      tone: "danger",
      title: used ? t.admin.media.inUseTitle : t.admin.media.deleteTitle,
      body: used ? (
        <>
          <p>{t.admin.media.inUseBody}</p>
          <ul className="mt-xs list-disc pl-md text-ink">
            {m.usedIn.map((p) => (
              <li key={p.id}>{p.name}</li>
            ))}
          </ul>
        </>
      ) : (
        t.admin.media.deleteBody
      ),
      confirmLabel: used ? t.admin.media.deleteAnyway : t.confirm.delete,
    });
    if (ok) submit({ intent: "delete", id: m.id, force: used ? "1" : "0" }, { method: "post" });
  };

  const upload = (files: FileList | null) => {
    if (!files?.length || !uploadForm.current) return;
    const input = uploadForm.current.elements.namedItem("files") as HTMLInputElement;
    const transfer = new DataTransfer();
    for (const f of Array.from(files)) transfer.items.add(f);
    input.files = transfer.files;
    uploadForm.current.requestSubmit();
  };

  return (
    <div>
      <PageHeader
        title={t.admin.nav.media}
        description={interpolate(t.admin.media.hint, { mb: formatNumber(loaderData.maxMb, locale) })}
        actions={
          <>
          <PhoneUploadButton onReceived={() => void revalidator.revalidate()} className={loaderData.configured ? undefined : "pointer-events-none opacity-50"} />
          <label
            className={clsx(
              "inline-flex h-10 cursor-pointer items-center gap-xs whitespace-nowrap rounded-md bg-primary px-md text-button text-on-primary active:bg-primary-active",
              (busy || !loaderData.configured) && "pointer-events-none opacity-50",
            )}
          >
            <ImageUp className="size-4" /> {busy ? t.common.loading : t.admin.media.upload}
            <input type="file" multiple accept={loaderData.accept} className="sr-only" onChange={(e) => upload(e.currentTarget.files)} />
          </label>
          </>
        }
      />

      {!loaderData.configured ? <p className="mb-md rounded-md border border-error/40 bg-canvas px-md py-sm text-body-sm text-error">{t.admin.media.notConfigured}</p> : null}
      {actionData?.error ? (
        <p role="alert" className="mb-md rounded-md border border-error/40 bg-canvas px-md py-sm text-body-sm text-error">
          {actionData.error}
        </p>
      ) : null}

      <Form ref={uploadForm} method="post" encType="multipart/form-data" className="hidden">
        <input type="hidden" name="intent" value="upload" />
        <input type="file" name="files" multiple />
      </Form>

      <SearchBox>
        {/* A search keeps the "Not used" filter on. */}
        {unused ? <input type="hidden" name="unused" value="1" /> : null}
        <Link
          to={lp(unused ? "/admin/media" : "/admin/media?unused=1")}
          className={clsx(
            "inline-flex h-10 items-center rounded-md border px-md text-body-sm",
            unused ? "border-ink bg-ink text-on-dark" : "border-hairline bg-canvas text-ink hover:bg-surface-soft",
          )}
        >
          {t.admin.media.unused}
        </Link>
      </SearchBox>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (loaderData.configured) upload(e.dataTransfer.files);
        }}
        className={clsx("rounded-xl border-2 border-dashed p-sm transition-colors", dragging ? "border-primary bg-primary/10" : "border-transparent")}
      >
        {loaderData.media.length ? (
          <ul className="grid grid-cols-2 gap-sm sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
            {loaderData.media.map((m) => (
              <li key={m.id} className="group flex flex-col overflow-hidden rounded-lg border border-hairline bg-canvas">
                <a href={m.url} target="_blank" rel="noreferrer" className="block aspect-square bg-surface-card">
                  <img src={m.url} alt={m.fileName} loading="lazy" className="size-full object-cover" />
                </a>
                <div className="flex flex-1 flex-col gap-xxs p-xs">
                  <p className="truncate text-caption font-semibold text-ink" title={m.fileName}>
                    {m.fileName}
                  </p>
                  <p className="text-caption text-muted">
                    {formatBytes(m.sizeBytes, locale)} · {formatDate(m.createdAt, locale, timeZone)}
                  </p>
                  <div className="mt-auto flex items-center justify-between gap-xxs pt-xxs">
                    {m.usedIn.length ? (
                      <Pill className={tone.quiet}>{interpolate(t.admin.media.usedIn, { count: formatNumber(m.usedIn.length, locale) })}</Pill>
                    ) : (
                      <Pill className={tone.off}>{t.admin.media.notUsed}</Pill>
                    )}
                    <span className="flex gap-xxs">
                      <button
                        type="button"
                        aria-label={t.admin.media.copy}
                        title={t.admin.media.copy}
                        onClick={() => {
                          void navigator.clipboard?.writeText(m.url);
                          setCopied(m.id);
                          setTimeout(() => setCopied(null), 1500);
                        }}
                        className="inline-flex size-8 items-center justify-center rounded-md border border-hairline text-ink hover:bg-surface-soft"
                      >
                        {copied === m.id ? <CheckIcon className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
                      </button>
                      <button
                        type="button"
                        aria-label={t.admin.delete}
                        title={t.admin.delete}
                        onClick={() => void remove(m)}
                        className="inline-flex size-8 items-center justify-center rounded-md border border-hairline text-error hover:bg-surface-soft"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-col items-center gap-sm rounded-xl border border-hairline bg-canvas px-md py-xxl text-center">
            <ImageUp className="size-8 text-muted" />
            <p className="text-body-sm text-muted">{params.get("q") || unused ? t.admin.crud.noResults : t.admin.media.empty}</p>
          </div>
        )}
      </div>

      <Pager page={loaderData.page} pages={loaderData.pages} />
    </div>
  );
}
