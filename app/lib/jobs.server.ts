import { db } from "./db.server";
import { queueEmail, sendDailySummaryEmail, sendInvoiceReminderEmail } from "./mail.server";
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
  // Claimed in one statement before sending, so even two overlapping runs send it once.
  const claimed = await db.$queryRaw<{ key: string }[]>`
    INSERT INTO "Setting" (key, value, "updatedAt") VALUES ('jobs', jsonb_build_object('dailySummaryFor', ${yesterday}::text), now() AT TIME ZONE 'UTC')
    ON CONFLICT (key) DO UPDATE SET value = "Setting".value || jsonb_build_object('dailySummaryFor', ${yesterday}::text), "updatedAt" = now() AT TIME ZONE 'UTC'
    WHERE "Setting".value->>'dailySummaryFor' IS DISTINCT FROM ${yesterday}::text
    RETURNING key`;
  if (!claimed.length) return false;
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
  const zone = await systemTimeZone();
  const hour = hourIn(now, zone);
  // Due dates are midnight at the start of the due day: an invoice is overdue from the next day.
  const today = dayStart(now, zone);
  if (hour < SUMMARY_HOUR || hour >= 21) return 0;
  const before = settingNumber(general.reminderDaysBefore, 2, 30);
  const every = Math.max(1, settingNumber(general.reminderEveryDays, 3, 30));
  const max = settingNumber(general.reminderMax, 3, 10);
  if (!max) return 0;
  const invoices = await db.invoice.findMany({
    // Only invoices whose next reminder is due, so ones that aren't yet can't fill the batch for good:
    // the first one from `before` days ahead, later ones once overdue and `every` days after the last.
    where: {
      status: "OPEN",
      dueDate: { not: null, lte: new Date(now.getTime() + before * DAY_MS) },
      customerEmail: { not: null },
      remindersSent: { lt: max },
      OR: [{ remindersSent: 0 }, { dueDate: { lt: today }, lastRemindedAt: { lte: new Date(now.getTime() - every * DAY_MS) } }],
    },
    select: { id: true, dueDate: true, remindersSent: true, lastRemindedAt: true },
    orderBy: { lastRemindedAt: { sort: "asc", nulls: "first" } },
    take: 100,
  });
  let sent = 0;
  for (const invoice of invoices) {
    const due = invoice.dueDate!.getTime();
    const overdue = invoice.dueDate! < today;
    const next = invoice.remindersSent === 0 ? due - before * DAY_MS : overdue ? (invoice.lastRemindedAt?.getTime() ?? 0) + every * DAY_MS : Number.POSITIVE_INFINITY;
    if (now.getTime() < next) continue;
    // Counted first, so two cron runs at once can't both send it.
    const claimed = await db.invoice.updateMany({
      where: { id: invoice.id, remindersSent: invoice.remindersSent, status: "OPEN" },
      data: { remindersSent: { increment: 1 }, lastRemindedAt: now },
    });
    if (!claimed.count) continue;
    queueEmail(() => sendInvoiceReminderEmail(invoice.id, overdue));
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
