import type { WalletProvider } from "~/generated/prisma/enums";
import { asciiDigits } from "./phone";

/**
 * Reads the money-received SMS that bKash, Nagad, Rocket, Upay and the other wallets send to a
 * wallet's phone.
 *
 * Only incoming money counts (received, payment received, cash in, and cash out to an agent
 * number). Outgoing transfers, offers and OTPs return null. The wording differs a little per
 * provider and changes over time, so the patterns look for the parts every message has: an
 * amount in Tk, a transaction id and, usually, the payer's number and the new balance.
 */
type ParsedSms = {
  provider: WalletProvider;
  amountMinor: number;
  trxId: string;
  /** +8801XXXXXXXXX, or null when the SMS doesn't show it. */
  payerNumber: string | null;
  balanceMinor: number | null;
};

/**
 * SMS sender ids (as they show on the phone) for each provider. The owner can add more in
 * Settings (`getSenderMap()`), e.g. when a provider starts sending from a new name.
 */
export const PROVIDER_SENDERS: Record<WalletProvider, string[]> = {
  BKASH: ["bKash"],
  NAGAD: ["NAGAD"],
  ROCKET: ["16216", "Rocket"],
  UPAY: ["upay"],
  CELLFIN: ["CellFin"],
  TAP: ["TAP", "Trust Axiata"],
  OKWALLET: ["OK Wallet"],
  IPAY: ["iPay"],
  PATHAOPAY: ["PathaoPay"],
};

const squash = (s: string) => s.replace(/[\s_-]/g, "").toLowerCase();

/** The provider an SMS sender id belongs to, or null for anyone else. */
export function providerFromSender(sender: string, map: Record<WalletProvider, string[]> = PROVIDER_SENDERS): WalletProvider | null {
  const s = squash(sender);
  for (const [provider, senders] of Object.entries(map) as [WalletProvider, string[]][]) {
    if (senders.some((x) => squash(x) === s)) return provider;
  }
  return null;
}

const MONEY = String.raw`([\d,]+(?:\.\d{1,2})?)`;

/** "1,234.50" → 123450 poisha. */
function toMinor(value: string | undefined): number | null {
  if (!value) return null;
  const n = Number(value.replace(/,/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

/** Money coming in to this wallet (as opposed to money it sent out). */
const INCOMING = [
  /\byou have received\b/i,
  /\bmoney received\b/i,
  /\breceived\s+(?:from|tk|bdt|payment)\b/i,
  /\bfunds?\s+received\b/i,
  /\bcredited\b/i,
  /\bTk\s*[\d,.]+\s+received\b/i,
  /\bcash[\s-]?in\b/i,
  // Nagad/Upay agents: "Cash Out Received." with the customer's number.
  /\bcash[\s-]?out\s+received\b/i,
  /\bpayment received\b/i,
  // An agent number gets "Cash Out ... from 01…" when a customer cashes out to it.
  /\bcash[\s-]?out\s+(?:Tk\s*[\d,.]+\s+)?from\b/i,
];

const OUTGOING = [
  /\bdebited\b/i,
  /\bsend money\b/i,
  /\byou have sent\b/i,
  /\bsent\s+to\b/i,
  /\bpayment\s+(?:of\s+)?Tk\s*[\d,.]+\s+to\b/i,
  /\bcash[\s-]?out\s+(?:Tk\s*[\d,.]+\s+)?to\b/i,
  // An agent number that gave cash in to a customer: "Cash In Tk 500 to 01…".
  /\bcash[\s-]?in\s+(?:of\s+)?(?:Tk\s*[\d,.]+\s+)?to\s+(?:\+?88)?01/i,
];

/** Wallet SMS that mention money received but bring none from a payer: requests, cashback, and transfers that failed, are waiting or were taken back. */
const NOT_RECEIVED = /\b(?:money\s+request|requested|cash\s?back|fail(?:ed|ure)?|unsuccessful|declined|rejected|pending|revers(?:al|ed))\b/i;

const AMOUNT = new RegExp(String.raw`(?:Tk|BDT|৳)\.?\s*${MONEY}`, "i");
const BALANCE = new RegExp(String.raw`\bBalance\b[^\d]{0,24}?${MONEY}`, "i");
const TRX_ID = /\b(?:TrxID|TxnID|Trx\s?ID|Txn\s?ID|Transaction\s?ID|Transaction\s?No|Txn\s?No|Trx\s?No)\.?\s*[:.#]?\s*([A-Z0-9]{6,20})\b/i;
const PAYER = [/\b(?:from|sender|A\/C|Uddokta|Agent|Customer)\s*(?:no\.?|number)?\s*:?\s*(?:\+?88)?(01[3-9]\d{8})/i, /(?:\+?88)?(01[3-9]\d{8})/];

/** One line, ASCII digits, and Bangla letters in one form (phones write য় and ড় in two ways). */
const clean = (raw: string) => asciiDigits(raw.normalize("NFC")).replace(/\s+/g, " ").trim();

/**
 * The SMS up to the payer's own reference text ("Ref …"), which can say anything, even another
 * amount or "sent to". The whole SMS when it has no reference after the money it reports.
 */
function beforeReference(body: string, isIncoming: (text: string) => boolean) {
  const ref = /\bRef(?:erence)?\b/i.exec(body);
  const head = ref ? body.slice(0, ref.index) : body;
  return isIncoming(head) && AMOUNT.test(head) ? head : body;
}

/** The provider writes the TrxID and balance after the payer's reference: the last one is theirs. */
const lastMatch = (pattern: RegExp, text: string) => [...text.matchAll(new RegExp(pattern.source, "gi"))].at(-1)?.[1];

export function parseSms(provider: WalletProvider, rawBody: string): ParsedSms | null {
  const body = clean(rawBody);
  const isIncoming = (text: string) => INCOMING.some((r) => r.test(text));
  const head = beforeReference(body, isIncoming);
  if (!isIncoming(head) || OUTGOING.some((r) => r.test(head)) || NOT_RECEIVED.test(head)) return null;

  const trxId = lastMatch(TRX_ID, body)?.toUpperCase();
  const amountMinor = toMinor(AMOUNT.exec(head)?.[1]);
  if (!trxId || !amountMinor) return null;

  let payer: string | undefined;
  for (const pattern of PAYER) {
    payer = pattern.exec(head)?.[1];
    if (payer) break;
  }
  return {
    provider,
    amountMinor,
    trxId,
    payerNumber: payer ? `+88${payer}` : null,
    balanceMinor: toMinor(lastMatch(BALANCE, body)),
  };
}

type CreditSms = { amountMinor: number; trxId: string | null; balanceMinor: number | null };

/** Money in, in English or Bangla (bank SMS: "credited", "deposited", "Tk 500 Deposit"; "টাকা জমা হয়েছে"). */
const CREDIT_IN = [/\bdeposit(?:ed)?\b/i, /(?:Tk|BDT|৳)\.?\s*[\d,.]+\s+(?:has\s+been\s+)?received\b/i, /জমা\s*হয়েছে/, /পেয়েছেন/, /গ্রহণ\s*করেছেন/];
/** Money out in Bangla, on top of `OUTGOING`. */
const DEBIT_BN = [/পাঠিয়েছেন/, /কাটা\s*হয়েছে/, /উত্তোলন/, /খরচ/];
/** Offers that say "credited" without money arriving from a payer, and the owner's own savings schemes (DPS/FDR deposits). */
const PROMO = /\b(?:cashback|bonus|reward|offer|promo|discount|coupon|points?|dps|fdr)\b|ক্যাশব্যাক|বোনাস|অফার|ডিপিএস|এফডিআর|সঞ্চয়\s*(?:প্রকল্প|পত্র|স্কিম)/i;
/**
 * Money that didn't (or not yet, or not from a payer) arrive: failed, reversed, pending, rejected,
 * a payment or deposit that is due or only requested, loans and instalments, refunds. Narrow on
 * purpose: "credited due to transfer", "transfer request received" or "EMI card" are real credits.
 */
const NOT_A_CREDIT =
  /\b(?:fail(?:ed|ure)?|revers(?:al|ed)?|pending|reject(?:ed)?|declined?|unsuccessful|loan|instal?ments?)\b|\b(?:is|are|payment|amount|bill)\s+due\b|\bdue\s+(?:on|date|by)\b|\b(?:deposit|payment|withdrawal)\s+request\b|\bemi\s+(?:payment|due|deducted)\b|ব্যর্থ|বাতিল|ফেরত|বকেয়া|কিস্তি|ঋণ|অপেক্ষমাণ/i;
/** Bank SMS about money that left this account, or a cheque that isn't money yet. */
const NOT_ARRIVED =
  /\bfrom\s+your\s+(?:a\/c|ac|acct|account)\b.{0,80}\b(?:to|beneficiary)\b|\byour\s+payment\b.{0,80}\breceived\s+by\b|\b(?:cheque|chq)\b.{0,60}\breturn(?:ed)?\b|\breturned?\s+(?:cheque|chq)\b|\b(?:under|in|subject\s+to)\s+(?:clearing|clearance|realization)\b/i;
/** Amounts that aren't what arrived: the balance, limits, fees, charges, labelled before ("Balance Tk 125") or right after ("Tk 125 Balance"). */
const NOT_THE_AMOUNT = /\b(?:balance|bal|avl|available|limit|fee|charge|charges|vat|cost)\b[^\d]{0,16}$|ব্যালেন্স[^\d]{0,16}$|চার্জ[^\d]{0,16}$/i;
/** "Tk 500 Deposit": the label right after an amount names it, whatever came before (e.g. another line's balance). */
// Only spaces between: "Tk 500. Available Balance …" must not make 500 the balance.
const LABELLED_CREDIT = /^\s{0,2}(?:deposit(?:ed)?|credited|received)\b/i;
const NOT_THE_AMOUNT_AFTER = /^\s{0,2}(?:balance|bal|avl|available|limit|fee|charge|charges|vat|cost)\b|^\s{0,2}(?:ব্যালেন্স|চার্জ)/i;
/** Words next to the amount that arrived. */
const NEAR_BEFORE = /\b(?:amount|amt|credited|deposited|received|cash[\s-]?in)\b[^\d]{0,24}$|জমা[^\d]{0,16}$/i;
const NEAR_AFTER = /^[^\d]{0,24}?(?:\b(?:credited|deposit(?:ed)?|received)\b|জমা|এসেছে)/i;
/** The balance, labelled after the amount ("Tk. 125 Balance") or before it ("Balance Tk 125"). */
const CREDIT_BALANCE = [
  new RegExp(String.raw`(?:Tk|BDT|৳)\.?\s*${MONEY}\s*(?:Avl\.?\s*|Available\s+)?(?:Balance|Bal)\b`, "i"),
  BALANCE,
  new RegExp(String.raw`ব্যালেন্স[^\d]{0,16}?${MONEY}`),
];
const CANDIDATES = [
  new RegExp(String.raw`(?:Tk|BDT|৳)\.?\s*${MONEY}`, "gi"),
  new RegExp(String.raw`${MONEY}\s*(?:Tk|BDT|Taka|টাকা)`, "gi"),
  new RegExp(String.raw`\bAmount\s*:?\s*${MONEY}`, "gi"),
];

/**
 * Reads any bank's or wallet's money-received SMS for a dynamic Bangla QR: only the amount is
 * needed there, because each payment's amount is unique. It must say money came in, not that it
 * went out, and not be an offer. The amount is the one next to "amount"/"credited"/"deposit"/
 * "received"/"জমা" (on either side: banks write "Tk 500 Deposit" too), else the first Tk/BDT amount
 * that isn't the balance, a fee or a charge (labelled before or after it). The TrxID and balance
 * are kept when the SMS has them.
 */
export function parseCreditSms(rawBody: string): CreditSms | null {
  const full = clean(rawBody);
  const isIncoming = (text: string) => [...INCOMING, ...CREDIT_IN].some((r) => r.test(text));
  const body = beforeReference(full, isIncoming);
  if (!isIncoming(body) || [...OUTGOING, ...DEBIT_BN, PROMO, NOT_A_CREDIT, NOT_ARRIVED].some((r) => r.test(body))) return null;
  const found = CANDIDATES.flatMap((pattern) => [...body.matchAll(pattern)].map((m) => ({ index: m.index ?? 0, end: (m.index ?? 0) + m[0].length, minor: toMinor(m[1]) })))
    .filter(
      (c): c is { index: number; end: number; minor: number } =>
        Boolean(c.minor) &&
        (LABELLED_CREDIT.test(body.slice(c.end, c.end + 20)) || !NOT_THE_AMOUNT.test(body.slice(Math.max(0, c.index - 24), c.index))) &&
        !NOT_THE_AMOUNT_AFTER.test(body.slice(c.end, c.end + 20)),
    )
    .sort((x, y) => x.index - y.index);
  const near = found.find((c) => NEAR_BEFORE.test(body.slice(Math.max(0, c.index - 30), c.index)) || NEAR_AFTER.test(body.slice(c.end, c.end + 30)));
  const amountMinor = (near ?? found[0])?.minor;
  if (!amountMinor) return null;
  const balance = CREDIT_BALANCE.map((r) => lastMatch(r, full)).find(Boolean);
  return { amountMinor, trxId: lastMatch(TRX_ID, full)?.toUpperCase() ?? null, balanceMinor: toMinor(balance) };
}

/** Same sender id? (ignores case, spaces, dashes and underscores, as `providerFromSender` does) */
export const sameSender = (a: string, b: string) => Boolean(a.trim()) && squash(a) === squash(b);

const SENDER_LIST_MAX = 10;
const senderParts = (value: string) =>
  value
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

/**
 * A comma-separated list of sender ids (Settings' extra senders, a QR method's senders): at most
 * 10, each 2–40 characters, no repeats (by `sameSender`, so "bKash, BKASH" is one).
 */
export const splitSenders = (value: string) => {
  const out: string[] = [];
  for (const s of senderParts(value)) if (s.length >= 2 && s.length <= 40 && !out.some((o) => sameSender(o, s))) out.push(s);
  return out.slice(0, SENDER_LIST_MAX);
};

/** What `splitSenders` would silently drop (too short or long, past the tenth): forms refuse these instead. */
export const badSenderList = (value: string) => senderParts(value).some((s) => s.length < 2 || s.length > 40) || splitSenders(value).length < new Set(senderParts(value).map(squash)).size;

/** Is `sender` one of the ids in a comma-separated list? */
export const senderListHas = (list: string, sender: string) => splitSenders(list).some((s) => sameSender(s, sender));

/** Money-received SMS without a TrxID (many bank SMS) are stored under an internal key with this prefix; it is never shown or sent as a TrxID. */
export const SMS_KEY_PREFIX = "SMS-";
/** The SMS's TrxID as people should see it: null for the internal key. */
export const shownTrxId = (trxId: string | null | undefined) => (trxId && !trxId.startsWith(SMS_KEY_PREFIX) ? trxId : null);
