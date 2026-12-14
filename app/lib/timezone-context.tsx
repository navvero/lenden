import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { DEFAULT_TIME_ZONE, deviceTimeZone, TIME_ZONE_COOKIE } from "./timezone";

type Zones = { viewer: string; system: string };

const TimeZoneContext = createContext<Zones>({ viewer: DEFAULT_TIME_ZONE, system: DEFAULT_TIME_ZONE });

/**
 * The timezones pages show dates in. The server renders moments in the viewer's zone from the `tz`
 * cookie (the system timezone on a first visit) and the browser hydrates in the same one, so they
 * match; right after, the device's own zone is used and remembered in the cookie for the next page.
 * Calendar dates (an invoice's due date) use the system timezone, whoever looks at them.
 */
export function TimeZoneProvider({ viewer, system, children }: Zones & { children: ReactNode }) {
  const [zone, setZone] = useState(viewer);
  useEffect(() => {
    const device = deviceTimeZone();
    if (!device) return;
    document.cookie = `${TIME_ZONE_COOKIE}=${encodeURIComponent(device)}; path=/; max-age=31536000; samesite=lax`;
    setZone(device);
  }, []);
  return <TimeZoneContext.Provider value={{ viewer: zone, system }}>{children}</TimeZoneContext.Provider>;
}

/** The viewer's timezone, for showing moments (created, paid, last seen…). */
export const useTimeZone = () => useContext(TimeZoneContext).viewer;

/** The system timezone, for showing calendar dates (invoice issue and due dates). */
export const useSystemTimeZone = () => useContext(TimeZoneContext).system;
