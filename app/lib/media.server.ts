import { db } from "./db.server";
import { getDictionary, type Locale } from "./i18n";
import { getBrandingSettings } from "./branding.server";
import { getGeneralSettings } from "./settings.server";
import { deleteObject, putObject, StorageError } from "./storage.server";

export const MEDIA_MAX_BYTES = 10 * 1024 * 1024;

/** Accepted types, checked against the file's magic bytes rather than the declared type. */
export const SIGNATURES: { type: string; ext: string; test: (b: Buffer) => boolean }[] = [
  { type: "image/jpeg", ext: "jpg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: "image/png", ext: "png", test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { type: "image/webp", ext: "webp", test: (b) => b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP" },
  { type: "image/gif", ext: "gif", test: (b) => b.subarray(0, 4).toString() === "GIF8" },
  { type: "image/avif", ext: "avif", test: (b) => b.subarray(4, 12).toString() === "ftypavif" },
];

export const MEDIA_ACCEPT = SIGNATURES.map((s) => s.type).join(",");

export type MediaUploadError = "type" | "size" | "storage";

/** Validate and upload one file to S3, then record it in the media library. */
export async function createMedia(file: File, uploadedById: string | null, phoneSessionId: string | null = null) {
  if (!file.size || file.size > MEDIA_MAX_BYTES) return { ok: false as const, error: "size" as MediaUploadError };
  const bytes = Buffer.from(await file.arrayBuffer());
  const sig = SIGNATURES.find((s) => s.test(bytes));
  if (!sig) return { ok: false as const, error: "type" as MediaUploadError };
  const fileName = (file.name || `image.${sig.ext}`).slice(0, 120);
  try {
    const { key, url } = await putObject(bytes, fileName.replace(/\.[^.]*$/, "") + `.${sig.ext}`, sig.type);
    const media = await db.media.create({ data: { key, url, fileName, mimeType: sig.type, sizeBytes: bytes.length, uploadedById, phoneSessionId } });
    return { ok: true as const, media };
  } catch (error) {
    if (error instanceof StorageError) return { ok: false as const, error: "storage" as MediaUploadError };
    throw error;
  }
}

type MediaPlace = { key: string; label: string };

/**
 * Where each file (by URL) is used: the business logo and branding images in Settings, wallet,
 * bank/QR and app logos, QR images and images inside instructions. When something new starts
 * using media, add it here so deleting warns first.
 */
export async function mediaUsageMap(urls: string[], locale: Locale): Promise<Map<string, MediaPlace[]>> {
  const out = new Map<string, MediaPlace[]>(urls.map((u) => [u, []]));
  if (!urls.length) return out;
  const t = getDictionary(locale);
  const [general, branding, wallets, methods, apps, invoices] = await Promise.all([
    getGeneralSettings(),
    getBrandingSettings(),
    db.wallet.findMany({
      where: { OR: urls.flatMap((u) => [{ logoUrl: u }, { qrUrl: u }, { instructionsBn: { contains: u } }, { instructionsEn: { contains: u } }]) },
      select: { id: true, label: true, logoUrl: true, qrUrl: true, instructionsBn: true, instructionsEn: true },
    }),
    db.payMethod.findMany({
      where: { OR: urls.flatMap((u) => [{ logoUrl: u }, { qrUrl: u }, { instructionsBn: { contains: u } }, { instructionsEn: { contains: u } }]) },
      select: { id: true, label: true, logoUrl: true, qrUrl: true, instructionsBn: true, instructionsEn: true },
    }),
    db.app.findMany({ where: { logoUrl: { in: urls } }, select: { id: true, name: true, logoUrl: true } }),
    db.invoice.findMany({ where: { OR: urls.map((u) => ({ note: { contains: u } })) }, select: { id: true, number: true, note: true } }),
  ]);
  const add = (url: string, place: MediaPlace) => {
    const list = out.get(url);
    if (list && !list.some((p) => p.key === place.key)) list.push(place);
  };
  for (const u of urls) {
    if (general.logoUrl === u) add(u, { key: "settings", label: t.admin.media.where.settings });
    if ([branding.iconUrl, branding.logoUrl, branding.logoDarkUrl].includes(u)) add(u, { key: "branding", label: t.admin.media.where.branding });
    for (const w of wallets) {
      if (w.logoUrl === u || w.qrUrl === u || w.instructionsBn.includes(u) || w.instructionsEn.includes(u)) add(u, { key: `w:${w.id}`, label: `${t.admin.media.where.wallet}: ${w.label}` });
    }
    for (const m of methods) {
      if (m.logoUrl === u || m.qrUrl === u || m.instructionsBn.includes(u) || m.instructionsEn.includes(u)) add(u, { key: `m:${m.id}`, label: `${t.admin.media.where.method}: ${m.label}` });
    }
    for (const a of apps) if (a.logoUrl === u) add(u, { key: `a:${a.id}`, label: `${t.admin.media.where.app}: ${a.name}` });
    for (const i of invoices) if (i.note.includes(u)) add(u, { key: `i:${i.id}`, label: `${t.admin.media.where.invoice}: ${i.number}` });
  }
  return out;
}

/**
 * Delete a media file from S3 and the library. Without `force`, a file that is still used
 * is left alone and its usage is returned; with `force`, whatever showed it is left with a
 * missing image.
 */
export async function deleteMedia(mediaId: string, force: boolean, locale: Locale) {
  const media = await db.media.findUnique({ where: { id: mediaId } });
  if (!media) return { ok: true as const };
  const usage = (await mediaUsageMap([media.url], locale)).get(media.url) ?? [];
  if (usage.length && !force) return { ok: false as const, usage };
  try {
    await deleteObject(media.key);
  } catch (error) {
    if (error instanceof StorageError) return { ok: false as const, error: "storage" as const };
    throw error;
  }
  await db.media.delete({ where: { id: media.id } });
  return { ok: true as const };
}
