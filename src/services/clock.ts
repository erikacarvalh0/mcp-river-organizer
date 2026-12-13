/** Where River gets the time from. Tests pass a fixed clock; the server uses the system one. */
export interface Clock {
  now(): Date;
  /** IANA time zone used to decide what "today" is. */
  timeZone: string;
}

export const systemClock: Clock = {
  now: () => new Date(),
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
};

/** A clock stopped at `iso`, for tests. */
export function fixedClock(iso: string, timeZone = "UTC"): Clock {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) throw new RangeError(`Invalid date: ${iso}`);
  return { now: () => new Date(date), timeZone };
}

/** The calendar date (YYYY-MM-DD) of `date` in `timeZone`. */
export function localDate(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Today's date (YYYY-MM-DD) for the clock's time zone. */
export function today(clock: Clock): string {
  return localDate(clock.now(), clock.timeZone);
}

const DAY_MS = 86_400_000;

function toUtc(date: string): number {
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(ms)) {
    throw new RangeError(`Invalid date: ${date}`);
  }
  return ms;
}

/** Calendar arithmetic on YYYY-MM-DD dates; no time zone or DST involved. */
export function addDays(date: string, days: number): string {
  return new Date(toUtc(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
}
