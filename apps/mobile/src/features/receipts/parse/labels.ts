import { corrected, dictionaryOf, hasAny, hasPhrase, plain, wordsOf } from './text';

/** What the amount on a row is, according to the words next to it. */
export type RowKind =
  | 'total'
  /** "IMPORTO", "AMOUNT": the total on card slips, when there's nothing better. */
  | 'amount'
  | 'subtotal'
  | 'tax'
  /** "IMPORTO PAGATO": what was paid in the end. */
  | 'paid'
  | 'card'
  | 'cash'
  | 'change'
  | 'voucher'
  | 'deposit'
  | 'discount'
  | 'rounding'
  | 'tip'
  /** Points, a price per person, litres: never money to pay. */
  | 'ignored'
  /** A bought thing, or anything else. */
  | 'item';

// Italian first, then English, German, French and Spanish. The first group that matches wins, so
// "TOTALE IVA" is tax and "TOTALE PUNTI" is nothing.
const TOTAL_WORDS = ['TOTALE', 'TOTAL', 'TOTALI', 'GESAMTBETRAG', 'SUMME', 'GESAMT', 'GESAMTSUMME', 'IMPORTO', 'TOT'];
const TAX_INCLUDED = [
  'TTC', 'INCL', 'INCLUSA', 'INCLUSO', 'INCLUSI', 'COMPRESA', 'COMPRESO', 'INCLUDING', 'INCLUDED', 'INC', 'INKL',
  'INKLUSIVE', 'INCLUIDO', 'INCLUIDOS', 'COMPRISE',
];

const KINDS: readonly (readonly [RowKind, readonly string[]])[] = [
  ['total', ['NETTO A PAGARE', 'NETTO DA PAGARE', 'NET A PAYER', 'NET TO PAY']],
  ['discount', ['BUONO SCONTO', 'BUONI SCONTO', 'SCONTO A PAGARE']],
  ['ignored', [
    'PUNTI', 'PUNTO', 'POINTS', 'PUNKTE', 'PUNTOS', 'SALDO PUNTI', 'CLUBCARD', 'A PERSONA', 'PER PERSONA', 'A TESTA',
    'PER PERSON', 'PRO PERSON', 'PAR PERSONNE', 'POR PERSONA', 'CAMBIO VALUTA', 'KURS', 'EXCHANGE RATE',
    'LITRI', 'LITRES', 'LITER', 'LITROS', 'VOLUME', 'EUR L', 'EURO L', 'EUR KG', 'PREZZO UNITARIO', 'PREZZO L', 'TARIFFA ORARIA', 'HAI RISPARMIATO',
    'RISPARMIO', 'RISPARMIATO', 'YOU SAVED', 'SAVINGS', 'CREDITO RESIDUO', 'SALDO CARTA',
    'PREAUTORIZZAZIONE', 'PRE AUTORIZZAZIONE', 'PREAUTHORISATION', 'DETRAIBILE', 'SALDO DISPONIBILE', 'TOTALE ORE', 'ORE', 'KM', 'PESO', 'BOLLINI', 'OMAGGIO', 'OMAGGI', 'ELIGIBLE', 'AHORRO',
    'VINCITA', 'RIMANENTE',
  ]],
  ['subtotal', [
    'SUBTOTALE', 'SUB TOTALE', 'SUBTOTAL', 'SUB TOTAL', 'TOTALE PARZIALE', 'PARZIALE', 'ZWISCHENSUMME', 'SOUS TOTAL',
    'SOUSTOTAL', 'TOTALE MERCE', 'SUMA PARCIAL', 'SUBTOTAAL',
  ]],
  ['rounding', ['ARROTONDAMENTO', 'ARROTOND', 'ROUNDING', 'RUNDUNG', 'ARRONDI', 'REDONDEO']],
  ['deposit', ['ACCONTO', 'CAPARRA', 'ANTICIPO', 'ANZAHLUNG', 'ACOMPTE', 'DEPOSIT']],
  ['voucher', [
    'NON RISCOSSO', 'BUONO PASTO', 'BUONI PASTO', 'TICKET RESTAURANT', 'TICKET', 'BUONO', 'BUONI', 'GIFT CARD', 'CARTA REGALO',
    'VOUCHER', 'GUTSCHEIN', 'TITRES RESTAURANT', 'TITRE RESTAURANT', 'CHEQUE DEJEUNER', 'EDENRED',
  ]],
  ['discount', [
    'SCONTO', 'SCONTI', 'ABBUONO', 'DISCOUNT', 'RABATT', 'NACHLASS', 'REMISE', 'REDUCTION', 'DESCUENTO', 'DTO', 'COUPON',
    'PROMO', 'PROMOZIONE',
  ]],
  ['tip', ['TIP', 'TIPS', 'GRATUITY', 'MANCIA', 'TRINKGELD', 'POURBOIRE', 'PROPINA']],
  ['paid', [
    'IMPORTO PAGATO', 'TOTALE PAGATO', 'AMOUNT PAID', 'TOTAL PAID', 'PAGATO', 'BEZAHLT', 'MONTANT PAYE', 'PAGADO',
    'IMPORTO RISCOSSO',
  ]],
  ['change', [
    'RESTO', 'CHANGE DUE', 'CASH CHANGE', 'RUCKGELD', 'RUECKGELD', 'WECHSELGELD', 'RENDU', 'MONNAIE', 'VUELTA', 'ZURUCK',
  ]],
  ['cash', [
    'CONTANTE', 'CONTANTI', 'CASH', 'GEG BAR', 'GEGEBEN', 'BARZAHLUNG', 'BARGELD', 'ESPECES', 'EFECTIVO', 'TENDERED',
    'METALICO', 'ENTREGADO',
  ]],
  ['card', [
    'PAGAMENTO ELETTRONICO', 'ELETTRONICO', 'ELETTRONICI', 'CARTA DI', 'CARTA CREDITO', 'CARTA DEBITO', 'CARTE DI',
    'BANCOMAT', 'PAGOBANCOMAT', 'POS', 'VISA', 'MASTERCARD', 'MAESTRO', 'AMEX', 'AMERICAN EXPRESS', 'CARTE BANCAIRE',
    'CB', 'TARJETA', 'EC KARTE', 'EC CASH', 'GIROCARD', 'KARTENZAHLUNG', 'KREDITKARTE', 'SATISPAY', 'APPLE PAY',
    'GOOGLE PAY', 'PAYPAL', 'CREDIT CARD', 'DEBIT CARD', 'CONTACTLESS', 'SANS CONTACT', 'PINNEN',
  ]],
];

const TAX = [
  'IVA', 'VAT', 'TAX', 'TAXES', 'MWST', 'UST', 'UMSATZSTEUER', 'STEUER', 'TVA', 'HT', 'IMPONIBILE', 'IMPONIBILI', 'NETTO',
  'NETTOBETRAG', 'BASE IMPONIBLE', 'CUOTA', 'ALIQUOTA', 'NET AMOUNT', 'IMPOSTA', 'IMPOSTE', 'BTW',
];
/** A bought thing in spite of the word for tax in it. */
const TAX_ITEMS = ['SOGGIORNO', 'CITY TAX', 'KURTAXE', 'SEJOUR', 'TURISTICA'];

const TOTAL = [
  'TOTALE', 'TOTALECOMPLESSIVO', 'TOT COMPLESSIVO', 'TOT EURO', 'TOT EUR', 'TOT', 'DA PAGARE', 'IMPORTO TOTALE',
  'IMPORTO DOVUTO', 'TOTAL', 'TOTALS', 'AMOUNT DUE', 'BALANCE DUE', 'TO PAY', 'SUMME', 'GESAMT', 'GESAMTBETRAG',
  'GESAMTSUMME', 'ZU ZAHLEN', 'ENDBETRAG', 'RECHNUNGSBETRAG', 'NET A PAYER', 'A PAYER', 'A PAGAR', 'IMPORTE TOTAL', 'TOTAAL', 'TE BETALEN',
];
const AMOUNT = ['IMPORTO', 'AMOUNT', 'BETRAG', 'MONTANT', 'IMPORTE', 'PEDAGGIO', 'CORRISPETTIVO'];
/** These count only when they are the whole label: "CARTA FORNO" and "CAMBIO OLIO" are things one buys. */
const CHANGE_ALONE = ['CAMBIO', 'CHANGE'];
const CARD_ALONE = ['CARTA', 'CARTE', 'CARD', 'KARTE', 'CREDIT', 'DEBIT', 'BANK CARD'];

const ITEM_HEADINGS = ['DESCRIZIONE', 'DESCRIPTION', 'DESCRIPCION', 'DESIGNATION', 'BEZEICHNUNG', 'ARTIKEL'];
/** Two of these on a row: it's the heading of the items or of the tax table. */
const HEADINGS = [
  'PREZZO', 'QTA', 'QUANTITA', 'IVA', 'IMPORTO', 'ALIQUOTA', 'IMPONIBILE', 'IMPOSTA', 'QTY', 'PRICE', 'AMOUNT',
  'NETTO', 'STEUER', 'BRUTTO', 'MENGE', 'PREIS', 'CANT', 'PRECIO', 'IMPORTE', 'CUOTA', 'QTE', 'PRIX', 'MONTANT',
];

/** "TOTALE PEZZI 8" counts things, but "TOTALE (3 ARTICOLI) 62,97" is a total. */
const COUNTED = ['PEZZI', 'ARTICOLI', 'ITEMS', 'ARTICLES', 'ARTIKEL', 'ARTICULOS', 'PZ'];

const DICTIONARY = dictionaryOf([
  ...KINDS.flatMap(([, phrases]) => phrases), ...TOTAL_WORDS, ...TAX_INCLUDED, ...TAX, ...TAX_ITEMS, ...TOTAL, ...AMOUNT,
]);

export function rowKind(text: string): RowKind {
  const words = corrected(wordsOf(text), DICTIONARY).filter((word) => /[A-Z]/.test(word));
  if (words.length === 0) return 'item';
  // "SUB-TOTAL" at the edge of a photo.
  if (/(?:^|\s)[A-Z0-9]{1,3}\s?-\s?TOTAL/.test(plain(text))) return 'subtotal';
  const priced = /\d ?[.,] ?\d/.test(text);
  if (!priced && hasAny(words, COUNTED)) return 'ignored';
  if (!priced && (hasAny(words, ITEM_HEADINGS) || HEADINGS.filter((heading) => words.includes(heading)).length >= 2)) {
    return 'ignored';
  }
  if (hasAny(words, TOTAL_WORDS) && hasAny(words, TAX_INCLUDED)) return 'total';
  for (const [kind, phrases] of KINDS) {
    if (hasAny(words, phrases)) return kind;
  }
  if (hasAny(words, TAX) && !hasAny(words, TAX_ITEMS)) return 'tax';
  if (hasAny(words, TOTAL)) return 'total';
  if (hasAny(words, AMOUNT)) return 'amount';
  const label = words.filter((word) => !/^EURO?$/.test(word)).join(' ');
  if (CHANGE_ALONE.includes(label)) return 'change';
  if (CARD_ALONE.includes(label)) return 'card';
  if (label === 'BAR') return 'cash';
  return 'item';
}

/** "Suggested tip", "Tip guide": the amounts under it are only suggestions. */
export function startsTipTable(text: string): boolean {
  const words = wordsOf(text);
  return hasAny(words, ['SUGGESTED TIP', 'SUGGESTED TIPS', 'SUGGESTED GRATUITY', 'TIP GUIDE', 'TIP SUGGESTIONS', 'GRATUITY GUIDE']);
}

/** A document for goods that were brought back, whatever the sign of its amounts. */
export function isRefundDocument(text: string): boolean {
  const words = wordsOf(text);
  return hasAny(words, ['PER RESO', 'RESO MERCE', 'PER ANNULLO', 'NOTA DI CREDITO', 'CREDIT NOTE', 'STORNOBELEG'])
    || (words.length <= 3 && hasPhrase(words, 'REFUND'));
}
