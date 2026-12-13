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

const OUTGOING = [/\bdebited\b/i, /\bsend money\b/i, /\byou have sent\b/i, /\bsent\s+to\b/i, /\bpayment\s+(?:of\s+)?Tk\s*[\d,.]+\s+to\b/i, /\bcash[\s-]?out\s+(?:Tk\s*[\d,.]+\s+)?to\b/i];

const AMOUNT = [new RegExp(String.raw`\bAmount\s*:?\s*(?:Tk|BDT|৳)\.?\s*${MONEY}`, "i"), new RegExp(String.raw`(?:Tk|BDT|৳)\.?\s*${MONEY}`, "i")];
const BALANCE = new RegExp(String.raw`\bBalance\b[^\d]{0,24}?${MONEY}`, "i");
const TRX_ID = /\b(?:TrxID|TxnID|Trx\s?ID|Txn\s?ID|Transaction\s?ID|Transaction\s?No|Txn\s?No|Trx\s?No)\.?\s*[:.#]?\s*([A-Z0-9]{6,20})\b/i;
const PAYER = [/\b(?:from|sender|A\/C|Uddokta|Agent|Customer)\s*(?:no\.?|number)?\s*:?\s*(?:\+?88)?(01[3-9]\d{8})/i, /(?:\+?88)?(01[3-9]\d{8})/];

export function parseSms(provider: WalletProvider, rawBody: string): ParsedSms | null {
  const body = asciiDigits(rawBody).replace(/\s+/g, " ").trim();
  if (!INCOMING.some((r) => r.test(body)) || OUTGOING.some((r) => r.test(body))) return null;

  const trxId = TRX_ID.exec(body)?.[1]?.toUpperCase();
  let amountMinor: number | null = null;
  for (const pattern of AMOUNT) {
    amountMinor = toMinor(pattern.exec(body)?.[1]);
    if (amountMinor) break;
  }
  if (!trxId || !amountMinor) return null;

  let payer: string | undefined;
  for (const pattern of PAYER) {
    payer = pattern.exec(body)?.[1];
    if (payer) break;
  }
  return {
    provider,
    amountMinor,
    trxId,
    payerNumber: payer ? `+88${payer}` : null,
    balanceMinor: toMinor(BALANCE.exec(body)?.[1]),
  };
}
