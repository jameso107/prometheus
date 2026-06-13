/**
 * Timezone handling. football-data.org returns UTC timestamps; we bucket and
 * display matches in the user's local timezone so calendar days line up with
 * what they actually watched. Defaults to the host machine's timezone, override
 * with APP_TIMEZONE (an IANA name like "America/New_York").
 */
export function appTimeZone(): string {
  return (
    process.env.APP_TIMEZONE ||
    process.env.NEXT_PUBLIC_APP_TIMEZONE ||
    Intl.DateTimeFormat().resolvedOptions().timeZone ||
    "UTC"
  );
}

/** Local calendar date ("yyyy-MM-dd") of a UTC instant, in the app timezone. */
export function localDate(utcIso: string, tz = appTimeZone()): string {
  // en-CA formats as 2026-06-12
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(utcIso));
}

/** Kickoff time ("7:00 PM") in the app timezone. */
export function localTime(utcIso: string, tz = appTimeZone()): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(utcIso));
}

/** Full local date + time, e.g. "Fri 12 Jun 2026 · 7:00 PM". */
export function localDateTime(utcIso: string, tz = appTimeZone()): string {
  const d = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(utcIso));
  return `${d} · ${localTime(utcIso, tz)}`;
}
