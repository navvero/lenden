import jpeg from "jpeg-js";
import jsQR from "jsqr";
import { PNG } from "pngjs";
import { readBanglaQr, type BanglaQrProblem } from "./bangla-qr";
import { db } from "./db.server";

type QrImageProblem = BanglaQrProblem | "notMedia" | "format" | "unreadable" | "tooLarge";

/** A QR photo needs far less; bigger images would only tie up the server while decoding. */
const MAX_PIXELS = 16_000_000;

/** RGBA pixels of a PNG or JPEG; other formats return null (the owner uploads PNG or JPG). */
function pixels(bytes: Buffer): { data: Uint8ClampedArray; width: number; height: number } | "tooLarge" | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    // Width and height sit in the IHDR chunk, right after the signature: check them before decoding.
    if (bytes.length < 24 || bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > MAX_PIXELS) return "tooLarge";
    const png = PNG.sync.read(bytes);
    return { data: new Uint8ClampedArray(png.data), width: png.width, height: png.height };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    const img = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: MAX_PIXELS / 1_000_000, maxMemoryUsageInMB: 256 });
    return { data: new Uint8ClampedArray(img.data), width: img.width, height: img.height };
  }
  return null;
}

/** Find the QR in an image: as it is first, then with colours flattened (wallet QRs are often pink or green). */
function findQr(img: { data: Uint8ClampedArray; width: number; height: number }) {
  const first = jsQR(img.data, img.width, img.height);
  if (first) return first.data;
  const flat = new Uint8ClampedArray(img.data);
  for (let i = 0; i < flat.length; i += 4) {
    const v = 0.3 * flat[i] + 0.59 * flat[i + 1] + 0.11 * flat[i + 2] < 200 ? 0 : 255;
    flat[i] = flat[i + 1] = flat[i + 2] = v;
  }
  return jsQR(flat, img.width, img.height, { inversionAttempts: "attemptBoth" })?.data ?? null;
}

/**
 * Read the Bangla QR in an image from the media library (only those: no fetching arbitrary URLs)
 * and check it can become a dynamic QR. Returns the QR's text and what it says.
 */
export async function readQrImage(url: string) {
  const media = await db.media.findFirst({ where: { url }, select: { url: true } });
  if (!media) return { ok: false as const, problem: "notMedia" as QrImageProblem };
  const res = await fetch(media.url).catch(() => null);
  if (!res?.ok) return { ok: false as const, problem: "unreadable" as QrImageProblem };
  let img: ReturnType<typeof pixels>;
  try {
    img = pixels(Buffer.from(await res.arrayBuffer()));
  } catch {
    // jpeg-js throws past its resolution limit, and either decoder on a broken file.
    return { ok: false as const, problem: "unreadable" as QrImageProblem };
  }
  if (img === "tooLarge") return { ok: false as const, problem: "tooLarge" as QrImageProblem };
  if (!img) return { ok: false as const, problem: "format" as QrImageProblem };
  const text = findQr(img);
  if (!text) return { ok: false as const, problem: "unreadable" as QrImageProblem };
  const read = readBanglaQr(text);
  return read.ok ? { ok: true as const, payload: text.trim(), qr: read.qr } : { ok: false as const, problem: read.problem as QrImageProblem };
}
