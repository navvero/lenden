/** Events the owner can get chat alerts for (Settings → Chat alerts; sent by notify.server.ts). */
export const ALERT_EVENTS = ["paid", "held", "review", "offline", "smart"] as const;
export type AlertEvent = (typeof ALERT_EVENTS)[number];
