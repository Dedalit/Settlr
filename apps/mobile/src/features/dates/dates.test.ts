import { formatRelativeDay, formatShortDate, parseApiDate } from './dates';

describe('parseApiDate', () => {
  it('reads ISO dates with micro- or milliseconds and offsets', () => {
    expect(parseApiDate('2026-12-10T12:10:56.734894+01:00')).toBe(Date.UTC(2026, 11, 10, 11, 10, 56, 734));
    expect(parseApiDate('2026-12-09T10:16:16.363+01:00')).toBe(Date.UTC(2026, 11, 9, 9, 16, 16, 363));
    expect(parseApiDate('2026-12-09T10:16:16Z')).toBe(Date.UTC(2026, 11, 9, 10, 16, 16));
    expect(parseApiDate('2026-12-09 10:16:16.5+00:00')).toBe(Date.UTC(2026, 11, 9, 10, 16, 16, 500));
  });

  it('returns null for missing or unreadable dates', () => {
    expect(parseApiDate(null)).toBeNull();
    expect(parseApiDate(undefined)).toBeNull();
    expect(parseApiDate('')).toBeNull();
    expect(parseApiDate('yesterday')).toBeNull();
  });
});

describe('formatRelativeDay', () => {
  const now = new Date(2026, 11, 10, 9, 30).getTime();
  const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).getTime();

  it('uses words for the last week', () => {
    expect(formatRelativeDay(at(10, 8), 'en-US', now)).toBe('today');
    // Later today (e.g. a clock that is slightly ahead) is still today.
    expect(formatRelativeDay(at(10, 23), 'en-US', now)).toBe('today');
    expect(formatRelativeDay(at(9, 23), 'en-US', now)).toBe('yesterday');
    expect(formatRelativeDay(at(7), 'en-US', now)).toBe('3 days ago');
    expect(formatRelativeDay(at(4), 'en-US', now)).toBe('6 days ago');
  });

  it('uses a date for older days', () => {
    expect(formatRelativeDay(at(3), 'en-US', now)).toBe('Dec 3');
    expect(formatRelativeDay(at(3), 'en-GB', now)).toBe('3 Dec');
    expect(formatRelativeDay(new Date(2025, 10, 20).getTime(), 'en-GB', now)).toBe('20 Nov 2025');
  });
});

describe('formatShortDate', () => {
  it('adds the year only for other years', () => {
    const now = new Date(2026, 5, 1).getTime();
    expect(formatShortDate(new Date(2026, 0, 2).getTime(), 'en-US', now)).toBe('Jan 2');
    expect(formatShortDate(new Date(2025, 0, 2).getTime(), 'en-US', now)).toBe('Jan 2, 2025');
  });

  it('falls back to English for an unknown locale', () => {
    const now = new Date(2026, 5, 1).getTime();
    expect(formatShortDate(new Date(2026, 0, 2).getTime(), 'not a locale!', now)).toBe('Jan 2');
  });
});
