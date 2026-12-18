import { z } from "zod";
import { ALERT_EVENTS, type AlertEvent } from "./alerts";
import { db } from "./db.server";
import { shownTrxId } from "./sms-parser";
import { formatDateTime, formatPrice } from "./format";
import { brandDictionary } from "./branding.server";
import { interpolate, localizePath, type Locale } from "./i18n";
import { queueEmail } from "./mail.server";
import { formatPhone } from "./phone";
import { readSetting } from "./setting-store.server";
import { ownerLocale, systemTimeZone } from "./settings.server";
import { publicOrigin } from "./site.server";
import { walletName } from "./wallets";

/**
 * Owner alerts in chat apps, next to the owner emails: Telegram (bot token + chat id), Discord and
 * Slack (incoming webhook URLs). Each event can be turned off in Settings. Messages are in the
 * owner's notification language (Settings), like the owner emails. Sending never blocks or breaks the request (`queueEmail` runs it later).
 */


/** Only the chat services' own webhook hosts, so the server can't be pointed anywhere else. */
const discordUrl = z.url().refine((u) => /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//.test(u));
const slackUrl = z.url().refine((u) => /^https:\/\/hooks\.slack\.com\/services\//.test(u));

export const notifySchema = z.object({
  telegramToken: z.union([z.literal(""), z.string().trim().regex(/^\d{5,15}:[A-Za-z0-9_-]{30,60}$/)]).default(""),
  telegramChatId: z.union([z.literal(""), z.string().trim().regex(/^-?\d{3,20}$|^@[A-Za-z0-9_]{5,40}$/)]).default(""),
  discordUrl: z.union([z.literal(""), discordUrl]).default(""),
  slackUrl: z.union([z.literal(""), slackUrl]).default(""),
  events: z.array(z.enum(ALERT_EVENTS)).default([...ALERT_EVENTS]),
});
type NotifySettings = z.infer<typeof notifySchema>;

export async function getNotifySettings(): Promise<NotifySettings> {
  return notifySchema.parse(await readSetting("notify"));
}

const TIMEOUT_MS = 8000;

/** Why a chat alert didn't go out: the service refused it, or it couldn't be reached. */
export class AlertError extends Error {
  constructor(readonly reason: "rejected" | "unreachable") {
    super(reason);
  }
}

async function post(url: string, body: unknown) {
  let response: Response;
  try {
    response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    console.error("Chat alert failed:", error);
    throw new AlertError("unreachable");
  }
  if (!response.ok) throw new AlertError("rejected");
}

type Channel = "telegram" | "discord" | "slack";

/** Send one text to one configured channel; throws an AlertError on failure (the settings test shows it). */
export async function sendToChannel(settings: NotifySettings, channel: Channel, text: string) {
  if (channel === "telegram") {
    if (settings.telegramToken && settings.telegramChatId) await post(`https://api.telegram.org/bot${settings.telegramToken}/sendMessage`, { chat_id: settings.telegramChatId, text, disable_web_page_preview: true });
  } else if (channel === "discord") {
    if (settings.discordUrl) await post(settings.discordUrl, { content: text.slice(0, 1900) });
  } else if (settings.slackUrl) {
    await post(settings.slackUrl, { text });
  }
}

/** Every configured channel that has `event` turned on. */
async function broadcast(event: AlertEvent, text: string) {
  const settings = await getNotifySettings();
  if (!settings.events.includes(event)) return;
  const channels: Channel[] = [
    ...(settings.telegramToken && settings.telegramChatId ? (["telegram"] as const) : []),
    ...(settings.discordUrl ? (["discord"] as const) : []),
    ...(settings.slackUrl ? (["slack"] as const) : []),
  ];
  for (const channel of channels) {
    try {
      await sendToChannel(settings, channel, text);
    } catch (error) {
      console.error(`Alert to ${channel} failed:`, error);
    }
  }
}

const link = (path: string, locale: Locale) => `${publicOrigin()}${localizePath(path, locale)}`;
const lines = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join("\n");

/** Queue an owner alert; it is built and sent after the response. */
export function alertOwner(event: AlertEvent, id: string) {
  queueEmail(() => buildAndSend(event, id));
}

async function buildAndSend(event: AlertEvent, id: string) {
  const text = await message(event, id);
  if (text) await broadcast(event, text);
}

/** The alert text, in the owner's language from Settings. */
async function message(event: AlertEvent, id: string): Promise<string | null> {
  const locale = await ownerLocale();
  const t = (await brandDictionary(locale)).alerts;
  if (event === "paid" || event === "review" || event === "smart") {
    const p = await db.payment.findUnique({ where: { id }, include: { wallet: true, method: true } });
    if (!p) return null;
    const amount = formatPrice(p.paidAmountMinor ?? p.amountMinor + p.feeMinor, locale);
    const title = event === "paid" ? interpolate(t.paid, { amount }) : event === "review" ? interpolate(t.review, { amount }) : interpolate(t.smart, { amount });
    return lines(
      title,
      p.description && `${t.for}: ${p.description}`,
      p.wallet && `${t.wallet}: ${walletName(p.wallet)}`,
      p.method && `${t.method}: ${p.method.label}`,
      p.trxId && `TrxID: ${p.trxId}`,
      p.payerNumber && `${t.from}: ${formatPhone(p.payerNumber, locale)}`,
      link(`/admin/payments/${p.id}`, locale),
    );
  }
  if (event === "held") {
    const s = await db.walletSms.findUnique({ where: { id }, include: { wallet: true } });
    if (!s) return null;
    return lines(
      interpolate(t.held, { amount: s.amountMinor != null ? formatPrice(s.amountMinor, locale) : "—" }),
      s.wallet && `${t.wallet}: ${walletName(s.wallet)}`,
      shownTrxId(s.trxId) && `TrxID: ${shownTrxId(s.trxId)}`,
      link("/admin/sms?status=held", locale),
    );
  }
  const d = await db.device.findUnique({ where: { id } });
  if (!d) return null;
  return lines(interpolate(t.offline, { name: d.name, time: d.lastSeenAt ? formatDateTime(d.lastSeenAt, locale, await systemTimeZone()) : "—" }), link(`/admin/devices/${d.id}`, locale));
}
