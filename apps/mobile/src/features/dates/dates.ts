// Dates from the API are ISO 8601 strings, sometimes with microseconds
// ("2026-12-10T12:10:56.734894+01:00"), which not every JavaScript engine parses.

/** The time of an API date in milliseconds, or null when it can't be read. */
export function parseApiDate(value: string | null | undefined): number | null {
  if (!value) return null;
  // Keep at most milliseconds: "…:56.734894+01:00" -> "…:56.734+01:00".
  const normalized = value.trim().replace(/(\.\d{3})\d+/, '$1').replace(' ', 'T');
  const time = Date.parse(normalized);
  return Number.isNaN(time) ? null : time;
}

const DAY = 24 * 60 * 60 * 1000;

function startOfDay(time: number): number {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

function dateFormatter(locale: string, withYear: boolean): Intl.DateTimeFormat {
  const key = `${locale}|${withYear}`;
  let formatter = dateFormatters.get(key);
  if (!formatter) {
    const options: Intl.DateTimeFormatOptions = withYear
      ? { day: 'numeric', month: 'short', year: 'numeric' }
      : { day: 'numeric', month: 'short' };
    try {
      formatter = new Intl.DateTimeFormat(locale, options);
    } catch {
      formatter = new Intl.DateTimeFormat('en-US', options);
    }
    dateFormatters.set(key, formatter);
  }
  return formatter;
}

/** A short date in the locale, with the year only when it isn't this year: "5 Dec", "5 Dec 2025". */
export function formatShortDate(time: number, locale: string, now: number = Date.now()): string {
  const withYear = new Date(time).getFullYear() !== new Date(now).getFullYear();
  return dateFormatter(locale, withYear).format(time);
}

/** "today", "yesterday", "3 days ago", or a short date for anything a week old or more. */
export function formatRelativeDay(time: number, locale: string, now: number = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(time)) / DAY);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return formatShortDate(time, locale, now);
}
