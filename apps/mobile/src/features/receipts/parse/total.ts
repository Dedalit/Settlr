import type { Cents } from '@/features/money/money';

import { type Amount, cutOffAmount, repairedAmounts, rowAmounts } from './amounts';
import { currencySigns } from './currency';
import { findDates } from './dates';
import { type RowKind, isRefundDocument, rowKind, startsTipTable } from './labels';
import type { Row } from './rows';

export type TotalResult =
  | {
      cents: Cents;
      problem: null;
      /** The rows that say so, for the currency next to them. */
      rows: Row[];
      /** How many independent things on the receipt confirm it. */
      votes: number;
    }
  | {
      cents: null;
      /**
       * missing: no total was found. unclear: more than one amount could be it, or the only one
       * can't be trusted. refund: money back, which isn't an expense.
       */
      problem: 'missing' | 'unclear' | 'refund';
      rows: Row[];
    };

/** Under this, the reader wasn't sure of the digits. Amounts it reads correctly are nearly always above. */
const SURE_OF_DIGITS = 0.8;

interface Entry {
  kind: RowKind;
  row: Row;
  index: number;
  amounts: Amount[];
  /** The last amount on the row: prices and totals are in the right-hand column. */
  last: Amount | null;
}

interface Candidate {
  cents: Cents;
  row: Row;
  index: number;
  /** Nothing about this reading is in doubt, so it doesn't need a second amount that confirms it. */
  solid: boolean;
}

/**
 * The amount that was paid, or null with the reason. A wrong amount is worse than none, so a total
 * has to be confirmed by another amount on the receipt (what was paid, cash minus change, the items
 * added up), or be the only candidate, read clearly, with nothing that speaks against it.
 */
export function findTotal(rows: readonly Row[]): TotalResult {
  const entries = readEntries(rows);
  const none = (problem: 'missing' | 'unclear' | 'refund'): TotalResult => ({
    cents: null,
    problem,
    rows: entries.filter(({ kind }) => kind === 'total' || kind === 'amount').map(({ row }) => row),
  });

  const totals = candidates(entries, 'total');
  if (rows.some((row) => isRefundDocument(row.text)) || totals.some(({ cents }) => cents < 0)) return none('refund');

  const evidence = new Evidence(entries);
  // "TOTALE" without a readable amount near it. What was paid can still tell, when it starts with the
  // digits that could be read or the items add up to it. Without that, another amount could be
  // taken for the total.
  const unread = entries.filter(({ kind, index }) => kind === 'total' && !totals.some((total) => Math.abs(total.index - index) <= 1));
  for (const { row, index } of unread) {
    const start = cutOffAmount(row);
    const paid = [...new Set(evidence.paid())].filter(
      (cents) => (start !== null && cents >= start && cents < start + 10) || evidence.addsUp(cents),
    );
    if (paid.length === 1) totals.push({ cents: paid[0]!, row, index, solid: false });
  }
  if (unread.length > 0 && !totals.some(({ cents }) => evidence.isPaid(cents))) return none('unclear');

  const choice =
    totals.length > 0
      ? chooseTotal(totals, evidence)
      : chooseWithoutTotal(entries, evidence);
  if (choice === 'missing' || choice === 'unclear') return none(choice);
  const named = [...totals, ...candidates(entries, 'amount')].filter(({ cents }) => cents === choice);
  const votes = Math.max(0, ...named.map((candidate) => evidence.votesFor(candidate)));
  return { cents: choice, problem: null, rows: named.map(({ row }) => row), votes };
}

function readEntries(rows: readonly Row[]): Entry[] {
  let inTipTable = false;
  const entries = rows.map((row, index): Entry => {
    if (startsTipTable(row.text)) inTipTable = true;
    let kind = rowKind(row.text);
    if (inTipTable && (kind === 'total' || kind === 'item')) kind = 'tip';
    let amounts = rowAmounts(row);
    if (amounts.length === 0 && kind !== 'item' && kind !== 'ignored') amounts = repairedAmounts(row);
    // "01/12/2026 17.33" holds a time, not a price.
    if (kind === 'item' && findDates(row.text).length > 0) amounts = [];
    return { kind, row, index, amounts, last: amounts.at(-1) ?? null };
  });

  // "Prezzo Totale" over the items is the heading of a column. A label with its amount under it
  // isn't: that amount has no label of its own.
  const first = entries.find(({ last }) => last);
  const isHeading = ({ kind, index, row }: Entry) =>
    (kind === 'total' || kind === 'amount') && !/\d/.test(row.text) &&
    first !== undefined && (index < first.index - 1 || (index < first.index && !isBareAmount(first)));
  return entries.map((entry) => (isHeading(entry) ? { ...entry, kind: 'ignored' } : entry));
}

function candidates(entries: readonly Entry[], kind: 'total' | 'amount'): Candidate[] {
  const found = entries.flatMap((entry): Candidate[] => {
    if (entry.kind !== kind) return [];
    const { row, index, amounts, last } = entry;
    const [above, under] = [entries[index - 1], entries[index + 1]].map((near) => (near && isBareAmount(near) ? near : null));
    if (last) {
      // Several amounts next to "TOTAL" are the columns of a tax table, or text run together. An
      // amount without a label right above or under it: the rows may have been paired up wrongly.
      const alone = amounts.length === 1 && [above, under].every((near) => !near || near.last!.cents === last.cents);
      return [{ cents: last.cents, row, index, solid: alone && isSure(last) && row.certain }];
    }
    // "TOTALE" in large letters, with the amount under it.
    if (under) {
      const large = under.row.height >= row.height * 0.8;
      return [{ cents: under.last!.cents, row: under.row, index: under.index, solid: !above && large && isSure(under.last!) && under.row.certain }];
    }
    return above ? [{ cents: above.last!.cents, row: above.row, index: above.index, solid: false }] : [];
  });
  // Swiss shops print the total in francs and again in euros: the first is the price.
  const foreign = found.filter(({ row }) => currencySigns(row.text).foreign.length > 0);
  return foreign.length > 0 && found.every((one) => foreign.includes(one) || currencySigns(one.row.text).euro) ? foreign : found;
}

const isSure = (amount: Amount) => !amount.repaired && amount.confidence >= SURE_OF_DIGITS;
const isBareAmount = ({ row, amounts }: Entry) =>
  amounts.length === 1 && /^\W*(?:EURO?|€)?[\s\d.,€$£-]+(?:EURO?|€)?\W*$/i.test(row.text);

/**
 * The other amounts on the receipt, and what they say about a total. Every independent source is one
 * vote for or against it.
 */
class Evidence {
  readonly rounding: Cents[];
  /** Parts of the total that were taken off or paid in another way before the last amount. */
  readonly parts: Cents[];
  readonly tips: Cents[];
  readonly discounts: Cents[];
  /** Discounts under the total. */
  readonly lateDiscounts: Cents[];
  private readonly entries: readonly Entry[];
  /** "IMPORTO PAGATO" and the cards, as printed. */
  private readonly printed: Cents[];
  private readonly cards: Cents[];
  private readonly cash: Cents[];
  private readonly change: Cents[];
  private readonly prices: Cents[];

  constructor(entries: readonly Entry[]) {
    this.entries = entries;
    const first = (...kinds: RowKind[]) => entries.find(({ kind }) => kinds.includes(kind))?.index;
    const total = first('total', 'amount') ?? -1;
    const end = first('total', 'amount', 'paid', 'cash') ?? entries.length;
    const of = (...kinds: RowKind[]) => entries.filter(({ kind, last }) => last && last.cents !== 0 && kinds.includes(kind));
    const cents = (list: readonly Entry[]) => list.map(({ last }) => Math.abs(last!.cents));
    // Before the total, "VISA" can only be something that was bought.
    const after = (list: readonly Entry[]) => list.filter(({ index }) => index > total);

    this.rounding = cents(of('rounding'));
    this.parts = cents(after(of('voucher', 'deposit')));
    this.tips = cents(of('tip'));
    this.discounts = cents(of('discount'));
    this.lateDiscounts = total === -1 ? [] : cents(after(of('discount')));
    this.printed = cents(after(of('paid', 'card')));
    this.cards = [...new Set(cents(after(of('card'))))];
    this.cash = cents(of('cash'));
    this.change = cents(of('change'));
    this.prices = entries
      // Above the total, a deposit is for a bottle.
      .filter(({ kind, last }) => last && (kind === 'item' || kind === 'deposit' || kind === 'voucher'))
      .filter(({ index, row }) => index < end && !isQuantity(row.text))
      .map(({ last }) => last!.cents);
  }

  /** What was paid, as printed, and what follows from the cash and the change. */
  paid(): Cents[] {
    const { inCash } = this;
    return [...this.printed, ...(inCash === null || inCash <= 0 ? [] : [inCash])];
  }

  /** Cash minus change. Null without both. */
  private get inCash(): Cents | null {
    return this.cash.length === 1 && this.change.length === 1 ? this.cash[0]! - this.change[0]! : null;
  }

  /** Cards, cash and vouchers together. */
  private paysTogether(total: Cents): boolean {
    const cash = this.inCash ?? (this.change.length === 0 ? sum(this.cash) : 0);
    const parts = sum(this.parts);
    const paid = [0, ...this.printed, sum(this.cards)].flatMap((amount) => [amount, amount + cash]);
    return paid.some((amount) => amount === total || (parts > 0 && amount + parts === total));
  }

  isPaid(total: Cents): boolean {
    return this.paysTogether(total) && !(this.printed.length === 0 && this.inCash !== null && this.inCash !== total);
  }

  /** More speaks for this total than against it. */
  isConfirmed(candidate: { cents: Cents; index: number }): boolean {
    const votes = this.votesFor(candidate);
    return votes > 0 && votes > this.votesAgainst(candidate.cents);
  }

  /** Nothing speaks against it. */
  isUndisputed({ cents }: { cents: Cents }): boolean {
    return this.votesAgainst(cents) === 0;
  }

  votesFor({ cents, index }: { cents: Cents; index: number }): number {
    const together = this.paysTogether(cents);
    const payments = [this.printed.includes(cents) || (this.parts.length > 0 && together), this.inCash === cents || (this.inCash === null && together)];
    const paid = payments.filter(Boolean).length || (together ? 1 : 0);
    if (this.isMisaligned(cents)) return paid;
    const repeated = this.entries.some(
      (entry) =>
        entry.index !== index &&
        (entry.kind === 'tax' || entry.kind === 'subtotal' || entry.kind === 'total' || entry.kind === 'amount') &&
        entry.amounts.some((amount) => amount.cents === cents && !amount.repaired),
    );
    return paid + (this.addsUp(cents) || repeated ? 1 : 0);
  }

  private votesAgainst(total: Cents): number {
    const { inCash } = this;
    const together = this.paysTogether(total);
    // Paid in parts (two cards, a card and cash, a voucher): then each of them is less than the total.
    const inParts = together && (!this.printed.includes(total) || (this.cards.length > 1 && sum(this.cards) === total));
    const otherPayment = !inParts && this.printed.some((amount) => amount !== total);
    const otherChange = !inParts && inCash !== null && inCash !== total;
    // Less cash than the total, and nothing for the rest.
    const tooLittle = inCash === null && this.cash.length > 0 && !together && this.printed.length === 0 && sum(this.cash) < total;
    // Prices are often incomplete, so when they add up to something else that is only half a vote.
    const otherSum = this.prices.length > 0 && !this.addsUp(total);
    return (
      (otherPayment ? 1 : 0) +
      (otherChange || tooLittle ? 1 : 0) +
      (otherSum ? 0.5 : 0) +
      (this.isMisaligned(total) ? 0.5 : 0)
    );
  }

  /** The prices, the subtotal, or net and tax add up to it. */
  addsUp(total: Cents): boolean {
    const prices = sum(this.prices);
    const discounts = -sum(this.discounts);
    const taxes = this.entries.filter(({ kind }) => kind === 'tax').flatMap(({ amounts }) => amounts.map(({ cents }) => cents));
    // Tax comes on top of the prices in the US.
    const adds = (value: Cents) => [0, ...taxes].some((tax) => value + tax === total || value + discounts + tax === total);
    if (this.prices.length > 0 && adds(prices)) return true;
    if (this.entries.some(({ kind, last }) => kind === 'subtotal' && last && last.cents > 0 && adds(last.cents))) return true;
    // No country takes more than 27%.
    return taxes.some((net, i) => taxes.some((tax, j) => i !== j && net + tax === total && tax <= net * 0.28));
  }

  /**
   * Labels and amounts were paired up wrongly: on curled paper all prices can end up some rows too
   * high or too low. Then sums and repeated amounts mean nothing.
   */
  private isMisaligned(total: Cents): boolean {
    const [cash, change] = [sum(this.cash), sum(this.change)];
    if (cash > 0 && change > cash) return true;
    return this.entries.some(({ kind, last, row }) => {
      // These always have an amount.
      if (kind === 'change') return !last;
      if (kind === 'subtotal') return !last || last.cents < 0;
      // Net and tax are parts of the total. A tax number is never next to an amount, and neither is
      // the date, and a total has no rate.
      if (kind === 'tax') return last !== null && (last.cents > total || /\d{9}/.test(row.text));
      if (kind === 'total') return row.pieces.length > 2 && row.pieces.some(({ text }) => /^\d{1,2}(?:[.,]\d+)? ?%$/.test(text));
      return row.pieces.length > 1 && findDates(row.text).length > 0 && rowAmounts({ ...row, pieces: row.pieces.slice(-1) }).length > 0;
    });
  }
}

function chooseTotal(totals: readonly Candidate[], evidence: Evidence): Cents | 'unclear' {
  const values = [...new Set(totals.map(({ cents }) => cents))].filter((cents) => cents > 0);
  const of = (cents: Cents) => totals.filter((candidate) => candidate.cents === cents);
  const confirmed = (cents: Cents) => of(cents).some((candidate) => evidence.isConfirmed(candidate));
  const trusted = (cents: Cents) =>
    confirmed(cents) || of(cents).some((candidate) => candidate.solid && evidence.isUndisputed(candidate));

  if (values.length === 1) {
    const total = values[0]!;
    if (confirmed(total)) return total;
    // Cash is rounded to 5 cents in Italy, and "SCONTO A PAGARE" goes off after the total: what
    // was paid in the end counts.
    const less = evidence
      .paid()
      .find((amount) => evidence.rounding.includes(Math.abs(amount - total)) || evidence.lateDiscounts.includes(total - amount));
    if (less !== undefined && of(total).some(({ solid }) => solid)) return less;
    return trusted(total) ? total : 'unclear';
  }

  // Several totals. One of them is it when the others follow from it: a deposit, a tip, a discount.
  const follows = (final: Cents, differences: readonly Cents[]) =>
    values.every((other) => other === final || differences.includes(Math.abs(final - other)));
  const largest = Math.max(...values);
  const solid = (cents: Cents) => of(cents).some((candidate) => candidate.solid);
  if (evidence.parts.length > 0 && follows(largest, evidence.parts) && solid(largest)) return largest;
  // "TOTALE CUCINA", "TOTALE BAR" and what they add up to.
  if (values.length > 2 && sum(values) === 2 * largest) return largest;
  const paid = values.filter((cents) => evidence.isPaid(cents));
  const last = totals.findLast(({ cents }) => cents > 0)?.cents;
  const final = paid.length === 1 ? paid[0] : paid.length === 0 ? last : undefined;
  if (final === undefined) return 'unclear';
  if (follows(final, [...evidence.tips, ...evidence.discounts, ...evidence.rounding]) && (solid(final) || paid.length === 1)) return final;
  // The rest are only rows with several columns, like the last line of a tax table.
  return paid.length === 1 && values.every((cents) => cents === final || !solid(cents)) && solid(final) ? final : 'unclear';
}

/** Card slips, parking tickets and petrol stations: "IMPORTO", or only what was paid. */
function chooseWithoutTotal(entries: readonly Entry[], evidence: Evidence): Cents | 'missing' | 'unclear' {
  const named = candidates(entries, 'amount').filter(({ cents }) => cents > 0);
  const values = [...new Set(named.map(({ cents }) => cents))];
  if (values.length > 1) {
    const paid = values.filter((cents) => evidence.isPaid(cents));
    return paid.length === 1 ? paid[0]! : 'unclear';
  }
  if (values.length === 1) {
    const sure = named.some((candidate) => evidence.isConfirmed(candidate) || (candidate.solid && evidence.isUndisputed(candidate)));
    return sure ? values[0]! : 'unclear';
  }
  const paid = [...new Set(evidence.paid())];
  if (paid.length !== 1) return paid.length === 0 ? 'missing' : 'unclear';
  const value = paid[0]!;
  const rows = entries.filter(({ kind, last }) => (kind === 'paid' || kind === 'card') && last?.cents === value);
  if (rows.length > 1 || evidence.addsUp(value)) return value;
  const [only] = rows;
  const sure = only?.kind === 'paid' && isSure(only.last!) && only.row.certain;
  return sure && evidence.isUndisputed({ cents: value }) ? value : 'unclear';
}

/** "2 x 1,45" or "0,512 kg x 23,90 €/kg" next to an item: its price is on another row. */
function isQuantity(text: string): boolean {
  return /^\W*\d+(?:[.,]\d+)?\s?(?:kg|g|l|lt|pz|st|stk|lb)?\s?(?:x|\*|×|@|à|a)\s?[€$£]?\s?\d+[.,]\d{2}\s?(?:€|eur)?(?:\s?\/\s?\w+)?\W*$/i.test(text);
}

function sum(values: readonly Cents[]): Cents {
  return values.reduce((total, value) => total + value, 0);
}
