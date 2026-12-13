import { type Clock, cycleDay } from "../services/index.js";
import type { CycleRecord } from "../store/index.js";
import { type Lang, t } from "../i18n/index.js";

/** River, the small dog. A snapshot test guards it: change it on purpose only. */
export const BANNER = [
  "   / \\__          _",
  "  (    @\\___ _ __(_)_   _____ _ __",
  "  /         O '__| \\ \\ / / _ \\ '__|",
  " /   (_____/| |  | |\\ V /  __/ |",
  "/_____/   U |_|  |_| \\_/ \\___|_|   organizer",
].join("\n");

export type PartOfDay = "morning" | "afternoon" | "evening";

/** Morning before 12:00, afternoon before 18:00, evening after that, in the clock's time zone. */
export function partOfDay(clock: Clock): PartOfDay {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      hourCycle: "h23",
      timeZone: clock.timeZone,
    }).format(clock.now()),
  );
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

/** Banner, greeting and "day N of M" line. */
export function renderHeader(clock: Clock, cycle: CycleRecord, today: string, lang: Lang): string {
  const { day, length } = cycleDay(cycle, today);
  const greeting = t(`render.greeting.${partOfDay(clock)}`, lang);
  return `${BANNER}\n\n ${greeting} ${t("render.cycle", lang, { day, length })}`;
}
