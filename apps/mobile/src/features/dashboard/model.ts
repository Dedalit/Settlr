// The app's view of the Home screen data (GET /api/dashboard, GET /api/balances/summary):
// amounts in cents, labels in the device locale, and the sentences that describe each chart for
// people who can't see it. Pure functions, used by the query hooks and the screen.

import type { BalancesSummaryResponse, DashboardResponse } from '@settlr/api-types';

import { categoryOption } from '@/features/expenses/categories';
import { type Cents, eurosToCents } from '@/features/money';

type Format = (cents: Cents) => string;

export interface DashboardStatsModel {
  /** What others owe you in total. At least 0. */
  owedToYou: Cents;
  /** What you owe others in total. At least 0. */
  youOwe: Cents;
  /** owedToYou minus youOwe. Positive: you're owed more than you owe. */
  net: Cents;
  /** Shares of expenses you paid that others still owe. */
  pendingShares: number;
}

export interface DaySpending {
  /** 0 = Monday … 6 = Sunday. */
  weekday: number;
  /** Short and long weekday names in the device locale ("Wed", "Wednesday"). */
  shortLabel: string;
  label: string;
  /** Your share of the expenses that day. */
  cents: Cents;
  isToday: boolean;
}

export interface CategorySpending {
  key: string;
  label: string;
  cents: Cents;
  /** Part of the month's total, 0 to 1. */
  share: number;
}

export interface MonthTotals {
  /** 0 = January … 11 = December, or null when the API's label isn't a known month. */
  month: number | null;
  shortLabel: string;
  label: string;
  /** Everything spent in your groups that month. */
  total: Cents;
  /** Settlements paid to you that month. */
  settled: Cents;
}

export interface Dashboard {
  stats: DashboardStatsModel;
  /** Monday to Sunday of the current week. */
  week: DaySpending[];
  /** This month's spending by category, largest first. */
  categories: CategorySpending[];
  /** The last six months, oldest first. */
  months: MonthTotals[];
}

export interface BalancePerson {
  id: number;
  name: string;
  avatar: string | null;
  /** Positive: they owe you. Negative: you owe them. */
  balance: Cents;
}

export interface BalancesSummary {
  owedToYou: Cents;
  youOwe: Cents;
  net: Cents;
  /** Up to three people with the largest open balance, largest first. */
  people: BalancePerson[];
}

const API_WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const API_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** At most this many category slices; the rest are added up as "Everything else". */
export const MAX_CATEGORY_SLICES = 6;

const nameFormatters = new Map<string, Intl.DateTimeFormat>();

function nameFormatter(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let formatter = nameFormatters.get(key);
  if (!formatter) {
    try {
      formatter = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
    } catch {
      formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
    }
    nameFormatters.set(key, formatter);
  }
  return formatter;
}

/** Weekday name in the locale; 0 = Monday. 2024-01-01 was a Monday. */
export function weekdayName(weekday: number, locale: string, width: 'short' | 'long'): string {
  return nameFormatter(locale, { weekday: width }).format(Date.UTC(2024, 0, 1 + weekday, 12));
}

/** Month name in the locale; 0 = January. */
export function monthName(month: number, locale: string, width: 'short' | 'long'): string {
  return nameFormatter(locale, { month: width }).format(Date.UTC(2024, month, 15, 12));
}

/** Monday-first weekday of a date in the device's time zone (0 = Monday). */
export function mondayFirstWeekday(time: number): number {
  return (new Date(time).getDay() + 6) % 7;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * This month's categories: names from older expenses ("Food") and new ones ("food") are merged,
 * labelled like the add-expense form, sorted largest first, and anything past the first few
 * slices is added up as "Everything else". Empty or zero categories are dropped.
 */
export function toCategories(rows: DashboardResponse['categorySpending']): CategorySpending[] {
  const merged = new Map<string, { label: string; cents: Cents }>();
  for (const row of rows) {
    const cents = eurosToCents(Number(row.value) || 0);
    if (cents <= 0) continue;
    const raw = (row.name ?? '').trim();
    const key = raw.toLowerCase() || 'other';
    const label = categoryOption(key)?.label ?? (raw ? capitalize(raw) : 'Other');
    const entry = merged.get(key);
    if (entry) entry.cents += cents;
    else merged.set(key, { label, cents });
  }
  const sorted = [...merged.entries()]
    .map(([key, value]) => ({ key, ...value }))
    .sort((a, b) => b.cents - a.cents || a.label.localeCompare(b.label));

  let slices = sorted;
  if (sorted.length > MAX_CATEGORY_SLICES) {
    const kept = sorted.slice(0, MAX_CATEGORY_SLICES - 1);
    const rest = sorted.slice(MAX_CATEGORY_SLICES - 1).reduce((sum, item) => sum + item.cents, 0);
    slices = [...kept, { key: 'everything-else', label: 'Everything else', cents: rest }];
  }
  const total = slices.reduce((sum, item) => sum + item.cents, 0);
  return slices.map((item) => ({ ...item, share: total > 0 ? item.cents / total : 0 }));
}

export function toDashboard(response: DashboardResponse, locale: string, now: number = Date.now()): Dashboard {
  const today = mondayFirstWeekday(now);
  const week: DaySpending[] = API_WEEKDAYS.map((apiName, index) => {
    // The API sends seven entries, Monday first; read them by name in case the order changes.
    const row = response.weeklySpending.find((day) => day.name === apiName) ?? response.weeklySpending[index];
    return {
      weekday: index,
      shortLabel: weekdayName(index, locale, 'short'),
      label: weekdayName(index, locale, 'long'),
      cents: Math.max(0, eurosToCents(Number(row?.amount) || 0)),
      isToday: index === today,
    };
  });

  const months: MonthTotals[] = response.monthlyOverview.map((row) => {
    const index = API_MONTHS.indexOf(row.name);
    const month = index === -1 ? null : index;
    return {
      month,
      shortLabel: month === null ? row.name : monthName(month, locale, 'short'),
      label: month === null ? row.name : monthName(month, locale, 'long'),
      total: Math.max(0, eurosToCents(Number(row.total) || 0)),
      settled: Math.max(0, eurosToCents(Number(row.settled) || 0)),
    };
  });

  const owedToYou = Math.max(0, eurosToCents(response.stats.owedToYou));
  const youOwe = Math.max(0, eurosToCents(response.stats.youOwe));
  return {
    stats: {
      owedToYou,
      youOwe,
      net: eurosToCents(response.stats.totalBalance),
      pendingShares: Math.max(0, Math.round(response.stats.pendingSettls) || 0),
    },
    week,
    categories: toCategories(response.categorySpending),
    months,
  };
}

export function toBalancesSummary(response: BalancesSummaryResponse): BalancesSummary {
  return {
    owedToYou: Math.max(0, eurosToCents(response.owedToYou)),
    youOwe: Math.max(0, eurosToCents(response.youOwe)),
    net: eurosToCents(response.net),
    people: response.people
      .map((person) => ({
        id: person.id,
        name: person.name || 'Someone',
        avatar: person.avatar,
        balance: eurosToCents(person.balance),
      }))
      .filter((person) => person.balance !== 0),
  };
}

// ---------------------------------------------------------------------------------------------
// Wording: the stats in words and a sentence per chart (visible, and read by screen readers).
// ---------------------------------------------------------------------------------------------

/** "Overall, you're owed €12.00", "Overall, you owe €12.00", "You're all settled up". */
export function netWording(net: Cents, format: Format): { text: string; tone: 'positive' | 'negative' | 'secondary' } {
  if (net > 0) return { text: `Overall, you're owed ${format(net)}`, tone: 'positive' };
  if (net < 0) return { text: `Overall, you owe ${format(-net)}`, tone: 'negative' };
  return { text: "You're all settled up", tone: 'secondary' };
}

/** "1 share", "29 shares". */
export function pendingWording(count: number): string {
  return count === 1 ? '1 share' : `${count} shares`;
}

export function weekTotal(week: readonly DaySpending[]): Cents {
  return week.reduce((sum, day) => sum + day.cents, 0);
}

/** "You spent €280.46 this week, most on Wednesday (€199.13)." */
export function weekSummary(week: readonly DaySpending[], format: Format): string {
  const total = weekTotal(week);
  if (total === 0) return "You haven't spent anything this week.";
  const top = week.reduce((best, day) => (day.cents > best.cents ? day : best), week[0]!);
  const days = week.filter((day) => day.cents > 0).length;
  if (days === 1) return `You spent ${format(total)} this week, all on ${top.label}.`;
  return `You spent ${format(total)} this week, most on ${top.label} (${format(top.cents)}).`;
}

/** Each day in words, for screen readers: "Monday €80.33, Tuesday nothing, …". */
export function weekDetails(week: readonly DaySpending[], format: Format): string {
  return week.map((day) => `${day.label} ${day.cents > 0 ? format(day.cents) : 'nothing'}`).join(', ');
}

export function categoriesTotal(categories: readonly CategorySpending[]): Cents {
  return categories.reduce((sum, item) => sum + item.cents, 0);
}

/** Whole percent for a share, at least "<1%" for a non-zero slice. */
export function percentText(share: number): string {
  if (share <= 0) return '0%';
  const percent = Math.round(share * 100);
  return percent === 0 ? '<1%' : `${percent}%`;
}

/** "Your groups spent €2,146.75 this month. Most went on Other (€609.41, 28%)." */
export function categoriesSummary(categories: readonly CategorySpending[], format: Format): string {
  const total = categoriesTotal(categories);
  if (total === 0) return 'No expenses in your groups this month yet.';
  const top = categories[0]!;
  if (categories.length === 1) return `Your groups spent ${format(total)} this month, all on ${top.label}.`;
  return `Your groups spent ${format(total)} this month. Most went on ${top.label} (${format(top.cents)}, ${percentText(top.share)}).`;
}

/**
 * "Your groups spent €4,875.27 in the last 6 months and you were paid back €10.37. Busiest month:
 * December (€2,146.75)."
 */
export function monthsSummary(months: readonly MonthTotals[], format: Format): string {
  const total = months.reduce((sum, month) => sum + month.total, 0);
  const settled = months.reduce((sum, month) => sum + month.settled, 0);
  const period = months.length === 1 ? 'this month' : `in the last ${months.length} months`;
  if (total === 0 && settled === 0) return `Nothing was spent or settled in your groups ${period}.`;
  const paidBack = settled > 0 ? `you were paid back ${format(settled)}` : 'nobody paid you back yet';
  const busiest = months.reduce((best, month) => (month.total > best.total ? month : best), months[0]!);
  const busiestText = total > 0 ? ` Busiest month: ${busiest.label} (${format(busiest.total)}).` : '';
  return `Your groups spent ${format(total)} ${period} and ${paidBack}.${busiestText}`;
}

/** Each month in words, for screen readers: "July: €774.85 spent, €10.37 settled; …". */
export function monthsDetails(months: readonly MonthTotals[], format: Format): string {
  return months.map((month) => `${month.label}: ${format(month.total)} spent, ${format(month.settled)} settled`).join('; ');
}
