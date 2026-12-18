/**
 * Bangla QR (EMVCo merchant-presented QR, as NPSB issues it): read the text inside an owner's QR
 * and turn it into a one-time QR for one payment's exact amount.
 *
 * The QR text is a row of fields, each `tag (2) + length (2) + value`, closed by a CRC-16 in tag 63.
 * NPSB QRs also carry a signature in tags 80 + 81 that covers the account fields only, so setting
 * the amount (54), marking the QR as one-time (01 = 12) and adding a reference (62/05) keeps it
 * valid; dropping the signature makes payer apps refuse the QR.
 */

type Field = { tag: string; value: string };

/** Split EMVCo text into fields; null when the lengths don't add up. */
function parseFields(text: string): Field[] | null {
  const fields: Field[] = [];
  let i = 0;
  while (i < text.length) {
    if (i + 4 > text.length) return null;
    const tag = text.slice(i, i + 2);
    const length = Number(text.slice(i + 2, i + 4));
    if (!/^\d{2}$/.test(tag) || !Number.isInteger(length) || i + 4 + length > text.length) return null;
    fields.push({ tag, value: text.slice(i + 4, i + 4 + length) });
    i += 4 + length;
  }
  return fields;
}

/** Fields back to text; null when a value is longer than the two-digit length allows. */
const encode = (fields: Field[]) => (fields.every((f) => f.value.length <= 99) ? fields.map((f) => f.tag + String(f.value.length).padStart(2, "0") + f.value).join("") : null);

/** CRC-16/CCITT-FALSE over the UTF-8 bytes, as four upper-case hex digits. */
function crc16(text: string) {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(text)) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** Close the fields with a fresh CRC (tag 63 always last). */
function withCrc(fields: Field[]) {
  const text = encode(fields.filter((f) => f.tag !== "63"));
  if (text == null) return null;
  const body = text + "6304";
  return body + crc16(body);
}

export type BanglaQrProblem = "notEmv" | "badCrc" | "noAccount" | "notTaka" | "unsigned";

type BanglaQr = {
  /** The account holder's name as the QR shows it (tag 59). */
  name: string;
  /** The account or wallet number inside the QR (NPSB template, subfield 03), when there is one. */
  account: string | null;
};

/** Merchant-account templates live in tags 26–51. */
const isAccountTag = (tag: string) => Number(tag) >= 26 && Number(tag) <= 51;

/**
 * Check that text read from an owner's QR can become a dynamic QR: EMVCo with a valid CRC, an
 * account template, Taka, and the NPSB signature (without it payer apps refuse an edited QR).
 */
export function readBanglaQr(text: string): { ok: true; qr: BanglaQr } | { ok: false; problem: BanglaQrProblem } {
  const fields = parseFields(text.trim());
  if (!fields || fields[0]?.tag !== "00" || fields[0].value !== "01") return { ok: false, problem: "notEmv" };
  const last = fields.at(-1);
  if (last?.tag !== "63" || crc16(text.trim().slice(0, -4)) !== last.value.toUpperCase()) return { ok: false, problem: "badCrc" };
  const account = fields.find((f) => isAccountTag(f.tag));
  if (!account) return { ok: false, problem: "noAccount" };
  const currency = fields.find((f) => f.tag === "53")?.value;
  if (currency && currency !== "050") return { ok: false, problem: "notTaka" };
  if (!fields.some((f) => f.tag === "80") || !fields.some((f) => f.tag === "81")) return { ok: false, problem: "unsigned" };
  // Room for the largest amount and a full reference.
  if (!dynamicQr(text, 99_999_999_99, "R".repeat(25))) return { ok: false, problem: "notEmv" };
  const inner = parseFields(account.value) ?? [];
  return { ok: true, qr: { name: fields.find((f) => f.tag === "59")?.value.trim() ?? "", account: inner.find((f) => f.tag === "03")?.value ?? null } };
}

/**
 * The owner's QR made one-time for `amountMinor` (poisha), with `reference` (the payment's public
 * id) in the additional data. Every other field keeps its place, so the signed layout is untouched:
 * 01 is set where it is, 54 and 62 go where EMVCo's ascending order puts them. Null when it can't
 * fit (`readBanglaQr` refuses such QRs).
 */
export function dynamicQr(payload: string, amountMinor: number, reference: string) {
  const fields = parseFields(payload.trim());
  if (!fields) return null;
  const ref = reference.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 25);
  const extra = parseFields(fields.find((f) => f.tag === "62")?.value ?? "") ?? [];
  const additional = encode([...extra.filter((f) => f.tag !== "05"), { tag: "05", value: ref }].sort((a, b) => a.tag.localeCompare(b.tag)));
  if (additional == null) return null;
  const added: Field[] = [
    { tag: "54", value: (amountMinor / 100).toFixed(2) },
    { tag: "62", value: additional },
  ];
  const out: Field[] = [];
  for (const f of fields) {
    if (f.tag === "63" || f.tag === "54" || f.tag === "62") continue;
    while (added.length && added[0].tag < f.tag) out.push(added.shift()!);
    out.push(f.tag === "01" ? { tag: "01", value: "12" } : f);
  }
  out.push(...added);
  if (!out.some((f) => f.tag === "01")) out.splice(1, 0, { tag: "01", value: "12" });
  return withCrc(out);
}
