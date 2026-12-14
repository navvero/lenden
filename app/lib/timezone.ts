/**
 * Timezones (IANA names, e.g. `Asia/Dhaka`). The database keeps every moment in UTC. Two zones
 * matter on top of that:
 * - the system timezone (Admin → Settings): where Lenden's days start for everything the server
 *   does on its own — "today" and daily limits, reports, the daily summary, reminder hours, dates
 *   in emails — and for calendar dates such as an invoice's due date;
 * - the viewer's device timezone: how pages show moments (see `TimeZoneProvider`).
 */

export const DEFAULT_TIME_ZONE = "Asia/Dhaka";

/** Cookie with the viewer's device timezone, so the server renders pages in it too. */
export const TIME_ZONE_COOKIE = "tz";

/** Some runtimes still list zones under old IANA names; these are today's. */
const CURRENT_NAMES: Record<string, string> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Asia/Rangoon": "Asia/Yangon",
  "Europe/Kiev": "Europe/Kyiv",
  "America/Godthab": "America/Nuuk",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Pacific/Truk": "Pacific/Chuuk",
  "Pacific/Ponape": "Pacific/Pohnpei",
  "Pacific/Enderbury": "Pacific/Kanton",
};

const currentZoneName = (zone: string) => CURRENT_NAMES[zone] ?? zone;

/** Whether this runtime knows the zone. */
export function isTimeZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || !zone || zone.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** The device's timezone, when the browser tells it. */
export function deviceTimeZone(): string | null {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone ? currentZoneName(zone) : null;
  } catch {
    return null;
  }
}

/** Every zone this runtime knows with its current offset, sorted by offset then name (for the Settings list). */
export function timeZoneOptions(at = new Date()): { value: string; label: string }[] {
  const zones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [DEFAULT_TIME_ZONE];
  return [...new Set(["UTC", ...zones].map(currentZoneName))]
    .map((zone) => {
      const minutes = offsetMinutes(at, zone);
      const sign = minutes < 0 ? "-" : "+";
      const abs = Math.abs(minutes);
      const offset = `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
      return { value: zone, label: `${zone.replace(/_/g, " ")} (${offset})`, minutes };
    })
    .sort((a, b) => a.minutes - b.minutes || a.value.localeCompare(b.value))
    .map(({ value, label }) => ({ value, label }));
}

/** The wall-clock parts of a moment in a zone. */
function parts(date: Date, zone: string) {
  const out: Record<string, number> = {};
  for (const p of new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(date)) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return { year: out.year, month: out.month, day: out.day, hour: out.hour % 24, minute: out.minute, second: out.second };
}

/** Minutes the zone is ahead of UTC at that moment (DST-aware). */
function offsetMinutes(date: Date, zone: string) {
  const p = parts(date, zone);
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

/** A wall-clock time in a zone ("2026-12-21T09:30" or "2026-12-21") as the moment it is. */
export function zonedTime(local: string, zone: string): Date {
  const [d, t = "00:00"] = local.split("T");
  const [y, m, day] = d.split("-").map(Number);
  const [h, min] = t.split(":").map(Number);
  const asUtc = Date.UTC(y, m - 1, day, h, min);
  // Two passes settle the offset around DST changes.
  let guess = asUtc - offsetMinutes(new Date(asUtc), zone) * 60000;
  guess = asUtc - offsetMinutes(new Date(guess), zone) * 60000;
  return new Date(guess);
}

/** The calendar day (YYYY-MM-DD) a moment falls on in a zone. */
export function dateKey(date: Date, zone: string): string {
  const p = parts(date, zone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** A day key moved by `days` ("2026-12-31", 1 → "2027-01-01"). */
export function addDays(key: string, days: number) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** The hour (0–23) a moment falls on in a zone. */
export const hourIn = (date: Date, zone: string) => parts(date, zone).hour;

/** Midnight in a zone of the day `date` falls on, `daysAgo` days back. */
export function dayStart(date: Date, zone: string, daysAgo = 0): Date {
  return zonedTime(addDays(dateKey(date, zone), -daysAgo), zone);
}

/** A moment as a `datetime-local` input value in a zone ("2026-12-21T09:30"). */
export function toLocalInput(date: Date, zone: string): string {
  const p = parts(date, zone);
  return `${dateKey(date, zone)}T${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}
