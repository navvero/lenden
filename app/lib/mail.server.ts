import type { Role } from "~/generated/prisma/enums";
import { db } from "./db.server";
import { shownTrxId } from "./sms-parser";
import { waitingWhere } from "./payment-state";
import { formatDate, formatDateTime, formatNumber, formatPrice } from "./format";
import { getDictionary, interpolate, localizePath, type Locale } from "./i18n";
import { formatPhone } from "./phone";
import { DEFAULT_BRAND_COLOR, DEFAULT_ICONS, monogram } from "./branding";
import { brandDictionary, siteBranding } from "./branding.server";
import { getGeneralSettings, ownerLocale, systemTimeZone } from "./settings.server";
import { publicOrigin } from "./site.server";
import { walletName } from "./wallets";
import nodemailer, { type Transporter } from "nodemailer";
import { runAfterResponse } from "./background.server";

/**
 * Transactional email over SMTP, configured from env:
 *
 * SMTP_HOST, SMTP_PORT        server (leave SMTP_HOST empty to turn email off)
 * SMTP_SECURE                 "true" for implicit TLS (465); otherwise STARTTLS when offered (587)
 * SMTP_USER, SMTP_PASS        credentials (optional for local relays such as Mailpit)
 * MAIL_FROM_NAME, MAIL_FROM_EMAIL   sender
 * ADMIN_NOTIFY_EMAIL          owner notifications; falls back to the email in Admin → Settings
 *
 * Sending never throws: a failed email must not break a payment or an admin action.
 */
type SmtpConfig = { host: string; port: number; secure: boolean; user?: string; pass?: string };

function smtpConfig(): SmtpConfig | null {
  const host = process.env.SMTP_HOST?.trim();
  if (!host) return null;
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465;
  return { host, port, secure, user: process.env.SMTP_USER || undefined, pass: process.env.SMTP_PASS };
}

/** Sender from MAIL_FROM_* (the name defaults to the product name); null when no sender address is set (email stays off). */
async function sender() {
  const email = process.env.MAIL_FROM_EMAIL?.trim();
  if (!email) return null;
  const name = process.env.MAIL_FROM_NAME?.trim() || (await siteBranding("en")).name;
  return { name, email };
}

/** One nodemailer transport per process. */
let transporter: Transporter | undefined;

function transport(smtp: SmtpConfig) {
  transporter ??= nodemailer.createTransport({ host: smtp.host, port: smtp.port, secure: smtp.secure, auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined });
  return transporter;
}

/** Send one email. Never throws; true when the SMTP server accepted it. */
async function send(to: string | null | undefined, subject: string, html: string) {
  const smtp = smtpConfig();
  const from = await sender();
  if (!smtp || !from || !to) return false;
  try {
    await transport(smtp).sendMail({ from: `"${from.name.replace(/"/g, "")}" <${from.email}>`, to, subject, html });
    return true;
  } catch (error) {
    console.error("Email failed:", subject, error);
    return false;
  }
}

/** Run an email job in the background so it never slows down or breaks the current request. */
export function queueEmail(job: () => Promise<unknown>) {
  runAfterResponse(job().catch((error) => console.error("Email job failed:", error)));
}

/** Where owner notifications go. */
async function ownerRecipient() {
  return process.env.ADMIN_NOTIFY_EMAIL?.trim() || (await getGeneralSettings()).email || null;
}

const siteUrl = () => publicOrigin();

// ---------- layout helpers (inline styles: email clients ignore stylesheets) ----------

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Stand in for palette colours in the body helpers (`button()`, `rowsTable()`); `layout()` fills them in. */
const BRAND_COLOR = "{{brandColor}}";
const HAIRLINE = "{{hairline}}";

async function layout(locale: Locale, title: string, bodyHtml: string) {
  const [t, general, branding] = await Promise.all([brandDictionary(locale), getGeneralSettings(), siteBranding(locale)]);
  // Payers see the business; the team's own emails carry the product name.
  const name = general.businessName || t.brand.name;
  const primary = branding.color?.primary ?? DEFAULT_BRAND_COLOR;
  const ink = branding.color?.ink ?? "#0F1F1C";
  // The rest of the palette: Lenden's own greys, or the brand's tinted ones.
  const c = { surfaceSoft: "#F7F6F2", body: "#33403C", hairlineSoft: "#EEECE5", muted: "#5D6A66", ...branding.color };
  // The business logo, else the brand's icon; a customised brand without one gets its monogram, never Lenden's mark.
  const iconUrl = general.logoUrl || branding.iconUrl || (branding.custom ? null : `${siteUrl()}${DEFAULT_ICONS.png192}`);
  const icon = iconUrl
    ? `<img src="${esc(iconUrl)}" width="32" height="32" alt="" style="width:32px;height:32px;border-radius:8px;object-fit:contain;vertical-align:middle;margin-right:10px">`
    : `<span style="display:inline-block;width:32px;height:32px;border-radius:8px;background:${primary};color:#ffffff;text-align:center;line-height:32px;font-size:18px;vertical-align:middle;margin-right:10px">${esc(monogram(name))}</span>`;
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;background:${c.surfaceSoft};font-family:'Anek Bangla','Hind Siliguri',Arial,sans-serif;color:${c.body}">
<div style="max-width:560px;margin:0 auto;padding:24px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border-radius:12px 12px 0 0;overflow:hidden"><tr><td style="height:6px;background:#E2136E;font-size:0;line-height:0">&nbsp;</td><td style="height:6px;background:#EC1C24;font-size:0;line-height:0">&nbsp;</td><td style="height:6px;background:#8C3494;font-size:0;line-height:0">&nbsp;</td><td style="height:6px;background:#FFC20E;font-size:0;line-height:0">&nbsp;</td><td style="height:6px;background:#0B7A3E;font-size:0;line-height:0">&nbsp;</td><td style="height:6px;background:#0077C8;font-size:0;line-height:0">&nbsp;</td><td style="height:6px;background:#0E8C87;font-size:0;line-height:0">&nbsp;</td></tr></table>
<div style="background:#ffffff;border-bottom:1px solid ${c.hairlineSoft};padding:16px 24px;font-size:18px;font-weight:700;color:${ink}">${icon}${esc(name)}</div>
<div style="background:#ffffff;border-radius:0 0 12px 12px;padding:24px;font-size:15px;line-height:1.6">
<h1 style="font-size:20px;color:${ink};margin:0 0 12px">${esc(title)}</h1>
${bodyHtml.replaceAll(BRAND_COLOR, primary).replaceAll(HAIRLINE, c.hairlineSoft)}
</div>
<p style="font-size:12px;color:${c.muted};text-align:center;margin-top:16px">${esc(t.mail.footer)}</p>
</div></body></html>`;
}

const p = (text: string) => `<p style="margin:0 0 12px">${esc(text)}</p>`;
const button = (href: string, label: string) =>
  `<p style="margin:20px 0 4px"><a href="${esc(href)}" style="background:${BRAND_COLOR};color:#ffffff;padding:12px 18px;border-radius:10px;text-decoration:none;font-weight:bold;display:inline-block">${esc(label)}</a></p>`;
const rowsTable = (rows: [string, string][]) =>
  `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:8px 0">${rows
    .map(([a, b]) => `<tr><td style="padding:6px 0;border-bottom:1px solid ${HAIRLINE}">${esc(a)}</td><td style="padding:6px 0;border-bottom:1px solid ${HAIRLINE};text-align:right">${esc(b)}</td></tr>`)
    .join("")}</table>`;


// ---------- account emails ----------

export async function sendPasswordChangedEmail(userId: string) {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user?.email) return;
  const locale = user.locale as Locale;
  const t = await brandDictionary(locale);
  await send(user.email, t.mail.passwordChanged.subject, await layout(locale, t.mail.passwordChanged.subject, p(t.mail.passwordChanged.body)));
}

export async function sendPasswordResetEmail(userId: string, link: string) {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user?.email) return;
  const locale = user.locale as Locale;
  const t = await brandDictionary(locale);
  await send(user.email, t.mail.reset.subject, await layout(locale, t.mail.reset.subject, p(t.mail.reset.body) + button(link, t.mail.reset.cta)));
}

/** A team account was created for someone, or their role changed. */
export async function sendAccessEmail(userId: string, role: Role, created: boolean) {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user?.email) return;
  const locale = user.locale as Locale;
  const t = await brandDictionary(locale);
  const body =
    p(interpolate(created ? t.mail.access.created : t.mail.access.changed, { name: user.name.split(" ")[0], role: t.admin.roles[role] })) +
    button(`${siteUrl()}${localizePath("/login", locale)}`, t.mail.access.cta);
  await send(user.email, t.mail.access.subject, await layout(locale, t.mail.access.subject, body));
}

// ---------- payment emails ----------

/** A payment was paid: tell the owner, and the payer when they gave an email. */
export async function sendPaymentPaidEmails(paymentId: string) {
  const ol = await ownerLocale();
  const payment = await db.payment.findUnique({ where: { id: paymentId }, include: { wallet: true } });
  if (!payment || payment.status !== "PAID") return;
  const amount = payment.paidAmountMinor ?? payment.amountMinor;
  const rows = (l: Locale): [string, string][] => {
    const m = getDictionary(l).mail.paid;
    return [
      [m.amount, formatPrice(amount, l)],
      ...(payment.description ? [[m.for, payment.description] as [string, string]] : []),
      ...(payment.wallet ? [[m.wallet, walletName(payment.wallet)] as [string, string]] : []),
      ...(payment.trxId ? [[m.trxId, payment.trxId] as [string, string]] : []),
      ...(payment.payerNumber ? [[m.from, formatPhone(payment.payerNumber, l)] as [string, string]] : []),
    ];
  };
  const a = getDictionary(ol).mail.paid;
  const ownerSubject = interpolate(a.ownerSubject, { amount: formatPrice(amount, ol) });
  await send(await ownerRecipient(), ownerSubject, await layout(ol, ownerSubject, rowsTable(rows(ol)) + button(`${siteUrl()}${localizePath(`/admin/payments/${payment.id}`, ol)}`, a.open)));
  if (payment.customerEmail) {
    const locale = payment.locale as Locale;
    const c = getDictionary(locale).mail.paid;
    const subject = interpolate(c.payerSubject, { amount: formatPrice(amount, locale) });
    const receipt = `${siteUrl()}${localizePath(`/pay/${payment.publicId}`, locale)}`;
    await send(payment.customerEmail, subject, await layout(locale, subject, p(c.payerBody) + rowsTable(rows(locale)) + button(receipt, c.receipt)));
  }
}

// ---------- device emails ----------

/** A paired phone stopped checking in: payments to its wallets won't be confirmed until it's back. */
export async function sendDeviceOfflineEmail(deviceId: string) {
  const ol = await ownerLocale();
  const device = await db.device.findUnique({ where: { id: deviceId }, include: { wallets: { select: { provider: true, label: true } } } });
  if (!device) return;
  const m = getDictionary(ol).mail.offline;
  const subject = interpolate(m.subject, { name: device.name });
  const body =
    p(interpolate(m.body, { name: device.name, time: device.lastSeenAt ? formatDateTime(device.lastSeenAt, ol, await systemTimeZone()) : "—" })) +
    (device.wallets.length ? rowsTable(device.wallets.map((w) => [m.wallet, walletName(w)])) : "") +
    p(m.fix) +
    button(`${siteUrl()}${localizePath(`/admin/devices/${device.id}`, ol)}`, m.open);
  await send(await ownerRecipient(), subject, await layout(ol, subject, body));
}

/** A phone was paired with a device (it replaces the last phone's key). */
export async function sendDevicePairedEmail(deviceId: string) {
  const ol = await ownerLocale();
  const device = await db.device.findUnique({ where: { id: deviceId } });
  if (!device?.pairedAt) return;
  const m = getDictionary(ol).mail.paired;
  const subject = interpolate(m.subject, { name: device.name });
  const body =
    p(interpolate(m.body, { name: device.name, time: formatDateTime(device.pairedAt, ol, await systemTimeZone()) })) +
    p(m.fix) +
    button(`${siteUrl()}${localizePath(`/admin/devices/${device.id}`, ol)}`, m.open);
  await send(await ownerRecipient(), subject, await layout(ol, subject, body));
}

// ---------- verification emails ----------

/** The balance check held an SMS: payments it would pay wait until the owner approves it. */
export async function sendSmsHeldEmail(smsId: string) {
  const ol = await ownerLocale();
  const sms = await db.walletSms.findUnique({ where: { id: smsId }, include: { wallet: true } });
  if (!sms?.needsReview) return;
  const m = getDictionary(ol).mail.held;
  const subject = interpolate(m.subject, { amount: sms.amountMinor != null ? formatPrice(sms.amountMinor, ol) : "—" });
  const rows: [string, string][] = [
    ...(sms.wallet ? [[m.wallet, walletName(sms.wallet)] as [string, string]] : []),
    [m.amount, sms.amountMinor != null ? formatPrice(sms.amountMinor, ol) : "—"],
    [m.trxId, shownTrxId(sms.trxId) ?? "—"],
    [m.smsBalance, sms.balanceMinor != null ? formatPrice(sms.balanceMinor, ol) : "—"],
    [m.expected, sms.expectedBalanceMinor != null ? formatPrice(sms.expectedBalanceMinor, ol) : m.unknown],
  ];
  await send(await ownerRecipient(), subject, await layout(ol, subject, p(m.body) + rowsTable(rows) + p(m.fix) + button(`${siteUrl()}${localizePath(`/admin/sms?status=held`, ol)}`, m.open)));
}

/** A smart-paid payment needs a look: its SMS is late, or it brought less money than asked. */
export async function sendSmartPaymentEmail(paymentId: string, reason: "late" | "short") {
  const ol = await ownerLocale();
  const payment = await db.payment.findUnique({ where: { id: paymentId }, include: { wallet: true } });
  if (!payment) return;
  const m = getDictionary(ol).mail.smart;
  const subject = interpolate(reason === "late" ? m.lateSubject : m.shortSubject, { amount: formatPrice(payment.amountMinor, ol) });
  const rows: [string, string][] = [
    [m.amount, formatPrice(payment.amountMinor, ol)],
    ...(payment.paidAmountMinor != null && reason === "short" ? [[m.received, formatPrice(payment.paidAmountMinor, ol)] as [string, string]] : []),
    ...(payment.wallet ? [[m.wallet, walletName(payment.wallet)] as [string, string]] : []),
    [m.trxId, payment.trxId ?? "—"],
    ...(payment.paidAt ? [[m.paidAt, formatDateTime(payment.paidAt, ol, await systemTimeZone())] as [string, string]] : []),
  ];
  const body = p(reason === "late" ? m.lateBody : m.shortBody) + rowsTable(rows) + button(`${siteUrl()}${localizePath(`/admin/payments/${payment.id}`, ol)}`, m.open);
  await send(await ownerRecipient(), subject, await layout(ol, subject, body));
}

// ---------- refund emails ----------

/** Money was given back: tell the payer how much, in their language. */
export async function sendRefundEmail(refundId: string) {
  const refund = await db.refund.findUnique({ where: { id: refundId }, include: { payment: true } });
  const payment = refund?.payment;
  if (!refund || !payment?.customerEmail) return;
  const locale = payment.locale as Locale;
  const m = getDictionary(locale).mail.refund;
  const subject = interpolate(m.subject, { amount: formatPrice(refund.amountMinor, locale) });
  const rows: [string, string][] = [
    [m.amount, formatPrice(refund.amountMinor, locale)],
    ...(payment.description ? [[m.for, payment.description] as [string, string]] : []),
    [m.note, refund.note],
  ];
  await send(payment.customerEmail, subject, await layout(locale, subject, p(m.body) + rowsTable(rows)));
}

// ---------- bank & QR emails ----------

/** A payer sent bank/QR proof: the owner checks the account and approves or rejects it. */
export async function sendProofSubmittedEmail(paymentId: string) {
  const ol = await ownerLocale();
  const payment = await db.payment.findUnique({ where: { id: paymentId }, include: { method: true } });
  if (!payment || payment.status !== "REVIEW") return;
  const m = getDictionary(ol).mail.proof;
  const subject = interpolate(m.subject, { amount: formatPrice(payment.amountMinor, ol) });
  const rows: [string, string][] = [
    [m.amount, formatPrice(payment.amountMinor, ol)],
    ...(payment.method ? [[m.method, payment.method.label] as [string, string]] : []),
    ...(payment.description ? [[m.for, payment.description] as [string, string]] : []),
    ...(payment.customerName ? [[m.payer, payment.customerName] as [string, string]] : []),
  ];
  await send(await ownerRecipient(), subject, await layout(ol, subject, p(m.body) + rowsTable(rows) + button(`${siteUrl()}${localizePath(`/admin/payments/${payment.id}`, ol)}`, m.open)));
}

/** Staff rejected the payer's proof: tell them why and send them back to the payment page. */
export async function sendProofRejectedEmail(paymentId: string) {
  const payment = await db.payment.findUnique({ where: { id: paymentId } });
  if (!payment?.customerEmail || payment.status !== "PENDING") return;
  const locale = payment.locale as Locale;
  const m = getDictionary(locale).mail.proofRejected;
  const subject = interpolate(m.subject, { amount: formatPrice(payment.amountMinor, locale) });
  const link = `${siteUrl()}${localizePath(`/pay/${payment.publicId}`, locale)}`;
  await send(payment.customerEmail, subject, await layout(locale, subject, p(m.body) + rowsTable([[m.reason, payment.reviewNote ?? "—"]]) + button(link, m.open)));
}

// ---------- invoice emails ----------

/** Send an open invoice to its customer, in the invoice's language. */
export async function sendInvoiceEmail(invoiceId: string, link: string) {
  const invoice = await db.invoice.findUnique({ where: { id: invoiceId } });
  if (!invoice?.customerEmail) return false;
  const locale = invoice.locale as Locale;
  const m = getDictionary(locale).mail.invoice;
  const business = (await getGeneralSettings()).businessName || (await siteBranding(locale)).name;
  const subject = interpolate(m.subject, { number: invoice.number, business });
  const rows: [string, string][] = [
    [m.number, invoice.number],
    [m.total, formatPrice(invoice.totalMinor, locale)],
    ...(invoice.dueDate ? [[m.due, formatDate(invoice.dueDate, locale, await systemTimeZone())] as [string, string]] : []),
  ];
  return send(invoice.customerEmail, subject, await layout(locale, subject, p(interpolate(m.body, { name: invoice.customerName.split(" ")[0] })) + rowsTable(rows) + button(link, m.cta)));
}

/** A reminder for an open invoice: due soon, or overdue. */
export async function sendInvoiceReminderEmail(invoiceId: string, overdue: boolean) {
  const invoice = await db.invoice.findUnique({ where: { id: invoiceId } });
  if (!invoice?.customerEmail || invoice.status !== "OPEN") return;
  const locale = invoice.locale as Locale;
  const m = getDictionary(locale).mail.reminder;
  const business = (await getGeneralSettings()).businessName || (await siteBranding(locale)).name;
  const subject = interpolate(overdue ? m.overdueSubject : m.dueSubject, { number: invoice.number, business });
  const rows: [string, string][] = [
    [m.number, invoice.number],
    [m.total, formatPrice(invoice.totalMinor, locale)],
    ...(invoice.dueDate ? [[m.due, formatDate(invoice.dueDate, locale, await systemTimeZone())] as [string, string]] : []),
  ];
  const link = `${siteUrl()}${localizePath(`/invoice/${invoice.publicId}`, locale)}`;
  const body = p(interpolate(overdue ? m.overdueBody : m.dueBody, { name: invoice.customerName.split(" ")[0] })) + rowsTable(rows) + button(link, m.cta);
  await send(invoice.customerEmail, subject, await layout(locale, subject, body));
}

// ---------- daily summary ----------

/** Yesterday at a glance for the owner: money in, per wallet, what still needs a look. */
export async function sendDailySummaryEmail(from: Date, to: Date) {
  const ol = await ownerLocale();
  const [paid, sms, unmatched, waiting, phones] = await Promise.all([
    db.payment.findMany({ where: { status: "PAID", paidAt: { gte: from, lt: to } }, include: { wallet: true } }),
    db.walletSms.count({ where: { status: "PARSED", receivedAt: { gte: from, lt: to } } }),
    db.walletSms.aggregate({ where: { status: "PARSED", payment: null, receivedAt: { gte: from, lt: to } }, _count: true, _sum: { amountMinor: true } }),
    db.payment.count({ where: waitingWhere }),
    db.device.findMany({ where: { isActive: true, keyHash: { not: null } }, select: { name: true, lastSeenAt: true } }),
  ]);
  const offline = phones.filter((d) => !d.lastSeenAt || Date.now() - d.lastSeenAt.getTime() > 15 * 60 * 1000);
  // A quiet day with nothing to look at isn't worth an email.
  if (!paid.length && !sms && !waiting && !offline.length) return;
  const m = getDictionary(ol).mail.summary;
  const amount = (p: { paidAmountMinor: number | null; amountMinor: number }) => p.paidAmountMinor ?? p.amountMinor;
  const total = paid.reduce((s, p) => s + amount(p), 0);
  const wallets = new Map<string, [string, number]>();
  for (const p of paid) {
    const key = p.wallet ? walletName(p.wallet) : m.noWallet;
    wallets.set(key, [key, (wallets.get(key)?.[1] ?? 0) + amount(p)]);
  }
  const day = formatDate(from, ol, await systemTimeZone());
  const subject = interpolate(m.subject, { day, amount: formatPrice(total, ol) });
  const notes = [
    unmatched._count ? interpolate(m.unmatched, { count: formatNumber(unmatched._count, ol), amount: formatPrice(unmatched._sum.amountMinor ?? 0, ol) }) : "",
    waiting ? interpolate(m.waiting, { count: formatNumber(waiting, ol) }) : "",
    offline.length ? interpolate(m.offline, { names: offline.map((d) => d.name).join(", ") }) : "",
  ].filter(Boolean);
  const body =
    rowsTable([
      [m.paid, `${formatPrice(total, ol)} · ${interpolate(m.count, { count: formatNumber(paid.length, ol) })}`],
      [m.sms, formatNumber(sms, ol)],
      ...[...wallets.values()].map(([name, minor]) => [name, formatPrice(minor, ol)] as [string, string]),
    ]) +
    notes.map(p).join("") +
    button(`${siteUrl()}${localizePath(`/admin`, ol)}`, m.open);
  await send(await ownerRecipient(), subject, await layout(ol, subject, body));
}
