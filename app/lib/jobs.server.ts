import { db } from "./db.server";
import { queueEmail, sendDailySummaryEmail, sendInvoiceReminderEmail } from "./mail.server";
import { readSetting, saveSettings } from "./setting-store.server";
import { getGeneralSettings, systemTimeZone } from "./settings.server";
import { dateKey, dayStart, hourIn } from "./timezone";

/** The summary for yesterday goes out on the first cron run after this hour (system timezone). */
const SUMMARY_HOUR = 9;
const DAY_MS = 86400000;

/** Once a day: email the owner what happened yesterday (when turned on in Settings). */
export async function dailySummary(now = new Date()) {
  if ((await getGeneralSettings()).dailySummary === "off") return false;
  const zone = await systemTimeZone();
  if (hourIn(now, zone) < SUMMARY_HOUR) return false;
  const yesterday = dateKey(dayStart(now, zone, 1), zone);
  const jobs = await readSetting("jobs", { fresh: true });
  if (jobs.dailySummaryFor === yesterday) return false;
  // Marked before sending; cron runs never overlap (see the cron route), so it goes out once.
  await saveSettings({ jobs: { ...jobs, dailySummaryFor: yesterday } as Record<string, string> });
  queueEmail(() => sendDailySummaryEmail(dayStart(now, zone, 1), dayStart(now, zone)));
  return true;
}

const settingNumber = (value: string, fallback: number, max: number) => {
  const n = Number(value);
  return value !== "" && Number.isInteger(n) && n >= 0 ? Math.min(n, max) : fallback;
};

/**
 * Invoice reminders (Settings): open invoices with a due date and a customer email get the first
 * reminder `reminderDaysBefore` days before the due date, then one every `reminderEveryDays` days
 * once overdue, `reminderMax` in all. Only in the daytime (9 am – 9 pm, system timezone).
 */
export async function invoiceReminders(now = new Date()) {
  const general = await getGeneralSettings();
  if (general.invoiceReminders === "off") return 0;
  const hour = hourIn(now, await systemTimeZone());
  if (hour < SUMMARY_HOUR || hour >= 21) return 0;
  const before = settingNumber(general.reminderDaysBefore, 2, 30);
  const every = Math.max(1, settingNumber(general.reminderEveryDays, 3, 30));
  const max = settingNumber(general.reminderMax, 3, 10);
  if (!max) return 0;
  const invoices = await db.invoice.findMany({
    where: { status: "OPEN", dueDate: { not: null, lte: new Date(now.getTime() + before * DAY_MS) }, customerEmail: { not: null }, remindersSent: { lt: max } },
    select: { id: true, dueDate: true, remindersSent: true, lastRemindedAt: true },
    take: 100,
  });
  let sent = 0;
  for (const invoice of invoices) {
    const due = invoice.dueDate!.getTime();
    const next = invoice.remindersSent === 0 ? due - before * DAY_MS : Math.max(due, (invoice.lastRemindedAt?.getTime() ?? 0) + every * DAY_MS);
    if (now.getTime() < next) continue;
    // Counted first, so two cron runs at once can't both send it.
    const claimed = await db.invoice.updateMany({
      where: { id: invoice.id, remindersSent: invoice.remindersSent, status: "OPEN" },
      data: { remindersSent: { increment: 1 }, lastRemindedAt: now },
    });
    if (!claimed.count) continue;
    queueEmail(() => sendInvoiceReminderEmail(invoice.id, now.getTime() > due));
    sent++;
  }
  return sent;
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
