import { db } from "./db.server";
import { dhakaDateKey, dhakaDayStart } from "./format";
import { queueEmail, sendDailySummaryEmail } from "./mail.server";
import { readSetting, saveSettings } from "./setting-store.server";
import { getGeneralSettings } from "./settings.server";

/** The summary for yesterday goes out on the first cron run after this hour, Bangladesh time. */
const SUMMARY_HOUR = 9;
const DAY_MS = 86400000;

/** Once a day: email the owner what happened yesterday (when turned on in Settings). */
export async function dailySummary(now = new Date()) {
  if ((await getGeneralSettings()).dailySummary === "off") return false;
  const dhakaHour = new Date(now.getTime() + 6 * 3600000).getUTCHours();
  if (dhakaHour < SUMMARY_HOUR) return false;
  const yesterday = dhakaDateKey(dhakaDayStart(now, 1));
  const jobs = await readSetting("jobs");
  if (jobs.dailySummaryFor === yesterday) return false;
  // Marked first, so two cron runs at once can't both send it.
  await saveSettings({ jobs: { ...jobs, dailySummaryFor: yesterday } as Record<string, string> });
  queueEmail(() => sendDailySummaryEmail(dhakaDayStart(now, 1), dhakaDayStart(now)));
  return true;
}

/** Drop records nobody needs any more. Payments, money-received SMS and invoices are kept for good. */
export async function housekeeping(now = new Date()) {
  const ago = (days: number) => new Date(now.getTime() - days * DAY_MS);
  const [deliveries, sms, resets, uploads] = await db.$transaction([
    db.webhookDelivery.deleteMany({ where: { status: "DELIVERED", deliveredAt: { lt: ago(30) } } }),
    db.walletSms.deleteMany({ where: { status: "IGNORED", payment: null, receivedAt: { lt: ago(180) } } }),
    db.passwordResetToken.deleteMany({ where: { expiresAt: { lt: ago(7) } } }),
    db.phoneUploadSession.deleteMany({ where: { expiresAt: { lt: ago(7) }, media: { none: {} } } }),
  ]);
  return { deliveries: deliveries.count, ignoredSms: sms.count, resetTokens: resets.count, uploadSessions: uploads.count };
}
