import { systemTimeZone } from "./settings.server";
import { isTimeZone, TIME_ZONE_COOKIE } from "./timezone";

/**
 * The viewer's timezone on the server: their device's, from the cookie the browser sets (see
 * `TimeZoneProvider`), else the system timezone. Pages render in it, and date-times typed into
 * admin forms are read in it, so what staff type is what they see.
 */
export async function viewerTimeZone(request: Request) {
  const match = request.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${TIME_ZONE_COOKIE}=([^;]+)`));
  const zone = match ? decodeURIComponent(match[1]) : null;
  return isTimeZone(zone) ? zone : systemTimeZone();
}
