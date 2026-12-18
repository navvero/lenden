import { createHash, randomBytes } from "node:crypto";
import { db } from "./db.server";
import { alertOwner } from "./notify.server";
import { queueEmail, sendDeviceOfflineEmail, sendDevicePairedEmail } from "./mail.server";

/**
 * Android phones that forward payment SMS. A device is created in the admin, then paired by
 * scanning a one-time QR code: the app sends the code to /api/device/pair and gets a long-lived
 * API key back. Only hashes are stored; the key is shown to nobody but the app.
 * A long-lived code lasts LONG_LIVED_TTL_MS and pairs any number of times: for pairing again after
 * a reset or reinstall, or someone who sets the phone up elsewhere. A device holds one key, so each
 * pairing replaces the previous phone's.
 */
const PAIR_TTL_MS = 10 * 60 * 1000;
const LONG_LIVED_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** A fresh pairing code for the device (older codes stop working). `longLived` makes it last 30 days and pair more than once. */
export async function createPairCode(deviceId: string, { longLived = false }: { longLived?: boolean } = {}) {
  const code = randomBytes(18).toString("base64url");
  const expiresAt = new Date(Date.now() + (longLived ? LONG_LIVED_TTL_MS : PAIR_TTL_MS));
  await db.device.update({ where: { id: deviceId }, data: { pairTokenHash: sha256(code), pairExpiresAt: expiresAt, pairReusable: longLived } });
  return { code, expiresAt };
}

/** What the QR code holds: the server address and the one-time code. */
export function pairingUri(origin: string, code: string) {
  return `lenden://pair?server=${encodeURIComponent(origin)}&code=${encodeURIComponent(code)}`;
}

/** Trade a pairing code for an API key. Replaces any key the device had; a long-lived code stays usable. */
export async function pairDevice(code: string, info: { appVersion?: string | null }) {
  if (!code || code.length > 64) return null;
  const device = await db.device.findUnique({ where: { pairTokenHash: sha256(code) } });
  if (!device || !device.isActive || !device.pairExpiresAt || device.pairExpiresAt < new Date()) return null;
  const key = `ldk_${randomBytes(32).toString("base64url")}`;
  // Claimed with the code still in place, so two phones racing with one one-time code can't both pair.
  const claimed = await db.device.updateMany({
    where: { id: device.id, pairTokenHash: device.pairTokenHash, isActive: true },
    data: {
      keyHash: sha256(key),
      keyPrefix: key.slice(0, 10),
      ...(device.pairReusable ? {} : { pairTokenHash: null, pairExpiresAt: null }),
      pairedAt: new Date(),
      lastSeenAt: new Date(),
      appVersion: info.appVersion ?? device.appVersion,
    },
  });
  if (!claimed.count) return null;
  // A pairing replaces the phone's key: the owner hears about each one, so a stranger's can't go unnoticed.
  queueEmail(() => sendDevicePairedEmail(device.id));
  return { key, device: { id: device.id, name: device.name } };
}

/** The paired, active device behind `Authorization: Bearer <key>`, or null. Marks it as seen. */
export async function authenticateDevice(request: Request) {
  const key = request.headers.get("authorization")?.match(/^Bearer\s+(ldk_[A-Za-z0-9_-]{20,80})$/)?.[1];
  if (!key) return null;
  const device = await db.device.findUnique({ where: { keyHash: sha256(key) } });
  if (!device?.isActive) return null;
  // Checking in again ends an offline spell, so the next one is reported too.
  await db.device.update({ where: { id: device.id }, data: { lastSeenAt: new Date(), offlineAlertedAt: null } });
  return device;
}

/** Forget the key and any open pairing code: the phone has to be paired again. */
export function revokeDevice(deviceId: string) {
  return db.device.update({ where: { id: deviceId }, data: { keyHash: null, keyPrefix: null, pairTokenHash: null, pairExpiresAt: null, pairReusable: false, pairedAt: null } });
}

/** A paired phone that hasn't checked in for this long is reported to the owner, once per spell. */
const OFFLINE_ALERT_MS = 30 * 60 * 1000;

/** Email the owner about paired, active phones that went quiet. Called by the cron route. */
export async function alertOfflineDevices() {
  const quiet = await db.device.findMany({
    where: { isActive: true, keyHash: { not: null }, offlineAlertedAt: null, lastSeenAt: { lt: new Date(Date.now() - OFFLINE_ALERT_MS) } },
    select: { id: true },
  });
  let alerted = 0;
  for (const { id } of quiet) {
    // Claimed one by one, so a phone that checked in meanwhile (or another run) isn't reported.
    const claimed = await db.device.updateMany({ where: { id, offlineAlertedAt: null, lastSeenAt: { lt: new Date(Date.now() - OFFLINE_ALERT_MS) } }, data: { offlineAlertedAt: new Date() } });
    if (!claimed.count) continue;
    queueEmail(() => sendDeviceOfflineEmail(id));
    alertOwner("offline", id);
    alerted++;
  }
  return alerted;
}
