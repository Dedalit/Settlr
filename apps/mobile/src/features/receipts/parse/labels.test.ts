import { type RowKind, isRefundDocument, rowKind } from './labels';

it.each<[RowKind, string[]]>([
  ['total', [
    'TOTALE', 'TOTALE COMPLESSIVO', 'TOTALE EURO', 'TOTALE EUR', 'Totale €', 'TOTALE (3 ARTICOLI)  62,97', 'TOTALE FATTURA', 'TOTALE DOCUMENTO', 'Importo totale',
    'DA PAGARE', 'TOTALE DA PAGARE', 'NETTO A PAGARE', 'TOTALE IVA INCLUSA', 'T O T A L E', 'T0TALE', 'TOTAIE', 'TOT. EURO',
    'TOTAL', 'GRAND TOTAL', 'AMOUNT DUE', 'Balance due', 'Total incl. VAT', 'SUMME', 'Gesamtbetrag', 'Zu zahlen', 'TOTAL TTC', 'TOTAL A PAYER',
    'NET À PAYER', 'TOTAL A PAGAR', 'Importe total', 'TOTAAL',
  ]],
  ['amount', ['IMPORTO', 'IMPORTO EUR', 'Amount', 'Betrag', 'MONTANT', 'IMPORTE']],
  ['subtotal', ['SUBTOTALE', 'B-TOTAL', 'SUB-TOTALE', 'Sub total', 'ZWISCHENSUMME', 'SOUS-TOTAL']],
  ['tax', [
    'DI CUI IVA', 'IVA 22%', 'TOTALE IVA', 'IMPONIBILE', 'P.IVA 01234567890', 'VAT 13.5%', 'Sales tax', 'MwSt 19%', 'TVA 10%', 'Total HT', 'Nettobetrag',
    'IVA 22% INCLUSA',
  ]],
  ['paid', ['IMPORTO PAGATO', 'Totale pagato', 'Amount paid']],
  ['card', ['PAGAMENTO ELETTRONICO', 'CARTA DI CREDITO', 'Bancomat', 'CARTA', 'VISA', 'CB EMV SANS CONTACT', 'TARJETA BANCARIA', 'Satispay']],
  ['cash', ['CONTANTI', 'PAGAMENTO CONTANTE', 'Cash', 'Geg. BAR', 'BAR EUR', 'ESPECES', 'EFECTIVO']],
  ['change', ['RESTO', 'Change', 'Rückgeld BAR', 'RENDU', 'CAMBIO']],
  ['voucher', ['TICKET RESTAURANT', 'BUONO PASTO', 'NON RISCOSSO']],
  ['deposit', ['Acconto versato', 'ANZAHLUNG']],
  ['discount', ['SCONTO', 'SCONTO 10%', 'TOTALE SCONTI', 'BUONO SCONTO', 'Remise fidélité']],
  ['rounding', ['ARROTONDAMENTO']],
  ['tip', ['MANCIA', 'Tip', 'Trinkgeld']],
  ['ignored', [
    'PUNTI 23', 'SALDO PUNTI', 'TOTALE PUNTI', 'A PERSONA (3)', 'QUOTA A TESTA', 'LITRI', 'PREZZO EUR/L', 'HAI RISPARMIATO', 'TOTALE PEZZI 8', 'PREAUTORIZZAZIONE',
    'DESCRIZIONE  IVA  PREZZO(€)', 'Descrizione  Q.tà  Totale', 'TOTAL ELIGIBLE TR', 'TOTALE ORE',
  ]],
  ['item', ['CAFFE', 'CARTA FORNO', 'Cambio olio motore', 'PUNTE SET', 'IMPOSTA DI SOGGIORNO', 'BAR CENTRALE', '12,50', '']],
])('%s', (kind, texts) => {
  expect(texts.map((text) => [text, rowKind(text)])).toEqual(texts.map((text) => [text, kind]));
});

it('knows documents for returned goods, not the small print about returns', () => {
  expect(isRefundDocument('emesso per RESO MERCE')).toBe(true);
  expect(isRefundDocument('NOTA DI CREDITO N. 12')).toBe(true);
  expect(isRefundDocument('Il reso è possibile entro 30 giorni')).toBe(false);
});
