// What the iOS balance widget shows: texts, amounts and names, ready to be drawn. Pure functions.
//
// The widget's own code runs outside the app and can't import anything, so everything is worded
// and formatted here (in the device locale) and stored by iOS as a property list. Property lists
// can't hold null or undefined: leave a field out instead.

import type { BalancesSummaryResponse } from '@settlr/api-types';

import { type Cents, eurosToCents } from '@/features/money/money';

/** The numbers are called out of date when the app hasn't refreshed them for this long. */
export const OUTDATED_AFTER_MS = 24 * 60 * 60 * 1000;

export interface WidgetPerson {
  name: string;
  /** "owes you €13.40", "you owe €8.10". */
  detail: string;
  /** Opens the friend's page. Left out for people who aren't your friends: they have no page. */
  url?: string;
}

/** No numbers: signed out, or nothing loaded yet. */
export interface WidgetMessageProps {
  kind: 'message';
  message: string;
}

export interface WidgetBalancesProps {
  kind: 'balances';
  /** "You're owed", "You owe", "All settled up". */
  title: string;
  amount?: string;
  /** Shown instead of the amount when that is zero. */
  detail?: string;
  /** Up to three people with an open balance (medium size only). */
  people: WidgetPerson[];
  /** When the numbers were loaded, in milliseconds. The widget counts the time since by itself. */
  updatedAt: number;
  /** Shown instead of fresh numbers once they are a day old. */
  outdated: boolean;
  /** Title and amount as one sentence, for VoiceOver. */
  spoken: string;
}

export type BalanceWidgetProps = WidgetMessageProps | WidgetBalancesProps;

/** What the widget shows from `date` on, until the next entry. */
export interface WidgetEntry {
  date: Date;
  props: BalanceWidgetProps;
}

export const SIGNED_OUT: BalanceWidgetProps = { kind: 'message', message: 'Sign in to see your balances' };
export const NO_DATA: BalanceWidgetProps = { kind: 'message', message: 'Open Settlr to see your balances' };

export interface WidgetData {
  summary: BalancesSummaryResponse;
  /** Who has a friend page to open. */
  friendIds: ReadonlySet<number>;
}

/** Formats cents as money in the device locale, e.g. "€12.00". */
type Format = (cents: Cents) => string;

/** A single entry replaces everything the widget had planned, including later entries. */
export function messageTimeline(props: BalanceWidgetProps, now: number): WidgetEntry[] {
  return [{ date: new Date(now), props }];
}

/** The balances now, and the same balances marked as out of date from tomorrow on. */
export function balancesTimeline(data: WidgetData, now: number, format: Format): WidgetEntry[] {
  const props = balancesProps(data, now, format);
  return [
    { date: new Date(now), props },
    { date: new Date(now + OUTDATED_AFTER_MS), props: { ...props, outdated: true } },
  ];
}

function balancesProps({ summary, friendIds }: WidgetData, now: number, format: Format): WidgetBalancesProps {
  const net = eurosToCents(summary.net);
  const people = summary.people
    .map((person) => ({ id: person.id, name: person.name.trim() || 'Someone', cents: eurosToCents(person.balance) }))
    .filter((person) => person.cents !== 0)
    .slice(0, 3);

  const { sentence, ...shown } = wording(net, people.length > 0, format);
  return {
    kind: 'balances',
    ...shown,
    people: people.map(({ id, name, cents }) => ({
      name,
      detail: cents > 0 ? `owes you ${format(cents)}` : `you owe ${format(-cents)}`,
      ...(friendIds.has(id) ? { url: `settlr://friends/${id}` } : {}),
    })),
    updatedAt: now,
    outdated: false,
    spoken: sentence,
  };
}

function wording(
  net: Cents,
  hasPeople: boolean,
  format: Format,
): Pick<WidgetBalancesProps, 'title' | 'amount' | 'detail'> & { sentence: string } {
  const amount = format(Math.abs(net));
  if (net > 0) return { title: "You're owed", amount, sentence: `You're owed ${amount} overall` };
  if (net < 0) return { title: 'You owe', amount, sentence: `You owe ${amount} overall` };
  // What you owe and what you're owed can cancel out without anyone having paid.
  if (hasPeople) {
    return {
      title: "You're even",
      detail: 'You owe as much as you are owed.',
      sentence: "You're even overall: you owe as much as you are owed",
    };
  }
  return {
    title: 'All settled up',
    detail: "Nobody owes you and you don't owe anyone.",
    sentence: "You're all settled up",
  };
}
