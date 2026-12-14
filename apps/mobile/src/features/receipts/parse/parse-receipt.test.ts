import { parseReceipt } from './parse-receipt';
import { type PrintedRow, TODAY, photoOf, read } from './test-receipt';

// Every shop, number and address here is invented (or a well-known chain with invented contents).

const SUPERMARKET: PrintedRow[] = [
  { text: 'ESSELUNGA', size: 2 },
  'ESSELUNGA S.P.A.',
  'VIA DEI TIGLI 12 - 20100 MILANO',
  'P.IVA 01234567890',
  'DOCUMENTO COMMERCIALE',
  'di vendita o prestazione',
  ['DESCRIZIONE', 'IVA', 'PREZZO(€)'],
  ['LATTE INTERO 1L', '4%', '1,59'],
  ['PANE CASERECCIO', '4%', '2,30'],
  ['PETTO POLLO', '10%', '7,85'],
  ['2 x 1,45'],
  ['PASSATA', '4%', '2,90'],
  ['SCONTO FIDATY', '', '-1,00'],
  ['SUBTOTALE', '14,64'],
  ['SCONTO', '-1,00'],
  { text: ['TOTALE COMPLESSIVO', '13,64'], size: 1.2 },
  ['DI CUI IVA', '1,01'],
  ['Pagamento elettronico', '13,64'],
  ['Resto', '0,00'],
  ['Importo pagato', '13,64'],
  '05-12-2026 18:42',
  'DOCUMENTO N. 0412-0087',
  'RT 99MEY012345',
  ['PUNTI FIDATY: 13', 'SALDO 1.482'],
];

const NOTHING = { currency: 'EUR', warnings: [] };

describe('Italian receipts', () => {
  it('a supermarket, with a discount and points', () => {
    expect(read(SUPERMARKET)).toEqual({
      description: 'Esselunga', total: 1364, currency: 'EUR', date: '2026-12-05', category: 'groceries', warnings: [],
    });
  });

  it('a trattoria, paid in cash: not the cash, not the change', () => {
    expect(
      read([
        { text: 'TRATTORIA DA GINO', size: 1.5 },
        'Piazza del Mercato 3',
        'P.IVA 11223344556',
        ['2 COPERTO', '4,00'],
        ['2 CACIO E PEPE', '24,00'],
        ['1 VINO CASA', '9,50'],
        ['TOTALE COMPLESSIVO €', '37,50'],
        ['DI CUI IVA', '3,41'],
        ['PAGAMENTO CONTANTE', '50,00'],
        ['RESTO', '12,50'],
        'TAVOLO 12  COPERTI 2',
        '21-11-2026 22:18',
      ]),
    ).toEqual({ ...NOTHING, description: 'Trattoria da Gino', total: 3750, date: '2026-11-21', category: 'food' });
  });

  it('a bar', () => {
    expect(
      read([{ text: 'BAR CENTRALE', size: 1.6 }, 'P.I. 10987654321', ['2 CAFFE', '2,40'], ['CORNETTO', '1,00'], ['TOTALE', '3,40'], ['CONTANTI', '5,00'], ['RESTO', '1,60'], '11/12/2026 08:12']),
    ).toMatchObject({ description: 'Bar Centrale', total: 340, date: '2026-12-11', category: 'food' });
  });

  it('a petrol station: not the litres, the price per litre or the preauthorisation', () => {
    expect(
      read(['ENI STATION', 'P.IVA 00987612345', 'POMPA N. 4', ['PREAUTORIZZAZIONE', '100,00'], ['LITRI', '28,42'], ['PREZZO EUR/L', '1,759'], ['IMPORTO EURO', '50,00'], 'AUT. 773412', '08/12/2026 07:55']),
    ).toMatchObject({ description: 'Eni', total: 5000, category: 'transport' });
  });

  it('a pharmacy: not the deductible part', () => {
    expect(
      read(['FARMACIA SAN MARCO', 'P.IVA 01357924680', ['MEDICINALE', '10%', '12,40'], ['CEROTTI', '22%', '5,30'], ['TOTALE EURO', '17,70'], ['IMPORTO DETRAIBILE', '12,40'], ['CARTA', '17,70']]),
    ).toMatchObject({ description: 'Farmacia San Marco', total: 1770, category: 'health' });
  });

  it('a parking ticket that only says what was paid', () => {
    expect(
      read(['PARCHEGGIO STAZIONE', 'P.IVA 05544332211', 'INGRESSO 05/12/2026 22:14', 'USCITA 06/12/2026 01:02', 'TICKET 00451298', ['IMPORTO PAGATO', '€ 6,50'], 'PAGATO CON CARTA **** 1199']),
    ).toMatchObject({ description: 'Parcheggio Stazione', total: 650, date: '2026-12-06', category: 'transport' });
  });

  it('a hotel invoice, with net and tax, a deposit and the rest to pay', () => {
    expect(
      read([
        { text: 'Grand Hotel Miralago', size: 1.8 },
        'P.IVA 02468013579',
        ['Fattura 553', 'Data 22/08/2026'],
        ['Soggiorno 4 notti', '1.120,00'],
        ['Ristorante', '86,56'],
        ['Tassa di soggiorno', '28,00'],
        ['TOTALE DOCUMENTO EUR', '1.234,56'],
        ['Acconto versato', '300,00'],
        ['Saldo da pagare', '934,56'],
      ]),
    ).toMatchObject({ description: 'Grand Hotel Miralago', total: 123456, date: '2026-08-22', category: 'accommodation' });
  });

  it('a card slip: not one of its many numbers', () => {
    expect(
      read([
        'NEXI', 'OSTERIA DEL PORTO', 'GENOVA GE', 'ACQUISTO', ['Eserc.', '000123456789'], ['Data 09/12/26', 'Ora 21:47'], ['TML 40112233', 'STAN 001877'],
        'AUT. 482913', 'PAN ************4417', ['IMPORTO EUR', '42,50'], 'TRANSAZIONE ESEGUITA', 'COPIA CLIENTE',
      ]),
    ).toMatchObject({ description: 'Osteria del Porto', total: 4250, currency: 'EUR', date: '2026-12-09', category: 'food' });
  });

  it('cash rounded to 5 cents: what was paid', () => {
    expect(
      read(['P.IVA 08899776655', ['GIORNALE', '4,49'], ['PENNE', '7,99'], ['TOTALE COMPLESSIVO', '12,48'], ['ARROTONDAMENTO', '0,02'], ['IMPORTO PAGATO', '12,50']])?.total,
    ).toBe(1250);
  });

  it('a discount under the total: what was paid', () => {
    const items: PrintedRow[] = ['FERRAMENTA COLOMBO', 'P.IVA 02233445566', ['TRAPANO', '38,00'], ['PUNTE', '12,00'], ['TOTALE', '50,00'], ['SCONTO 10%', '-5,00']];
    expect(read([...items, ['DA PAGARE', '45,00']])?.total).toBe(4500);
    expect(read([...items, ['IMPORTO PAGATO', '45,00']])?.total).toBe(4500);
  });

  it('paid with meal vouchers and a card: all of it', () => {
    expect(
      read(['AUTOGRILL', 'P.IVA 02538160033', ['RUSTICHELLA', '6,90'], ['MENU', '13,60'], ['TOTALE COMPLESSIVO', '20,50'], ['TICKET RESTAURANT', '8,00'], ['PAGAMENTO ELETTRONICO', '12,50'], ['IMPORTO PAGATO', '12,50']])?.total,
    ).toBe(2050);
  });

  it('paid with two cards, or a card and cash', () => {
    const items: PrintedRow[] = ['RISTORANTE AL MOLO', 'P.IVA 01122003344', ['2 FRITTO MISTO', '40,00'], ['1 VINO', '20,00'], ['TOTALE COMPLESSIVO', '60,00']];
    expect(read([...items, ['VISA', '35,00'], ['BANCOMAT', '25,00']])?.total).toBe(6000);
    expect(read([...items, ['CARTA DI CREDITO', '50,00'], ['CONTANTI', '10,00'], ['IMPORTO PAGATO', '60,00']])?.total).toBe(6000);
  });

  it('the heading of a column is not a total', () => {
    expect(
      read(['OFFICINA NERI', 'P.IVA 03344112255', ['Lavoro', 'Prezzo', 'Totale'], ['Cambio olio', '64,00'], ['Filtro', '40,00'], ['TOTALE', '104,00']])?.total,
    ).toBe(10400);
  });

  it('goods by weight: the price per kilo is not a price', () => {
    expect(
      read(['MACELLERIA ROSSI', 'P.IVA 03344112255', ['VITELLO', '12,24'], '0,512 kg x 23,90 €/kg', ['SALSICCIA', '5,10'], ['TOTALE', '17,34']])?.total,
    ).toBe(1734);
  });

  it('a price per person is not the total', () => {
    expect(read(['PIZZERIA VESUVIO', 'P.IVA 07654321098', ['3 MARGHERITA', '24,00'], ['3 BIRRA', '15,00'], ['TOTALE EURO', '39,00'], ['A PERSONA (3)', '13,00']])?.total).toBe(3900);
  });

  it('totals per department and what they add up to', () => {
    expect(read(['P.IVA 07654321098', ['TOTALE CUCINA', '40,00'], ['TOTALE BAR', '12,00'], ['TOTALE', '52,00']])?.total).toBe(5200);
  });
});

describe('receipts from abroad', () => {
  it('Ireland: not the suggested tips', () => {
    expect(
      read([
        'THE STAG & HARP', 'VAT IE1234567X', 'Table 8', ['2 Guinness', '€12.40'], ['1 Beef Stew', '€17.50'], ['TOTAL', '€29.90'], ['VAT 13.5% incl', '€3.56'],
        '30 Oct 2026 20:51', 'Suggested tip', ['10%', '€2.99'], ['20%', '€5.98'],
      ]),
    ).toEqual({ ...NOTHING, description: 'The Stag & Harp', total: 2990, date: '2026-10-30', category: 'food' });
  });

  it('the US: dollars, tax on top, the month first', () => {
    expect(
      read(["JOE'S DINER", ['Cheeseburger', '$14.50'], ['Fries', '$5.50'], ['Subtotal', '$20.00'], ['Tax', '$1.78'], ['Total', '$21.78'], 'TIP GUIDE', ['18% = $3.60', 'Total $25.38'], '11/20/2026 1:14 PM']),
    ).toEqual({ description: "Joe's Diner", total: 2178, currency: '$', date: '2026-11-20', category: 'food', warnings: [] });
  });

  it('the US: bottle deposits and savings in brackets', () => {
    expect(
      read(['CORNER GROCERY', ['SODA 6-PACK', '$5.99'], ['BOTTLE DEPOSIT', '$0.30'], ['BREAD', '$3.50'], ['SAVINGS CLUB', '($1.00)'], ['MILK', '$2.00'], ['MEMBER PRICE', '($0.50)'], ['SUB-TOTAL', '$11.29'], ['TOTAL', '$11.29']]),
    ).toMatchObject({ total: 1129, currency: '$' });
  });

  it('the UK: pounds', () => {
    expect(read([{ text: 'TESCO', size: 2 }, ['Sourdough', '£2.60'], ['Cheddar', '£3.90'], ['TOTAL', '£6.50'], ['Visa Debit', '£6.50']])).toMatchObject({
      description: 'Tesco', total: 650, currency: 'GBP', category: 'groceries',
    });
  });

  it('Germany: cash, change and a tax table', () => {
    expect(
      read([
        'REWE', '80331 München', 'UID Nr.: DE812706034', ['BIO MILCH 3,8%', '1,29 B'], ['WASCHMITTEL', '8,99 A'], ['SUMME EUR', '10,28'], ['Geg. BAR EUR', '20,00'],
        ['Rückgeld BAR EUR', '9,72'], ['A= 19,0%  7,55', '1,44', '8,99'], ['B= 7,0%  1,21', '0,08', '1,29'], ['Gesamtbetrag  8,76', '1,52', '10,28'], '12.09.2026 17:22',
      ]),
    ).toEqual({ ...NOTHING, description: 'Rewe', total: 1028, date: '2026-09-12', category: 'groceries' });
  });

  it('France and Spain', () => {
    expect(read(['LE PETIT ZINC', ['2 MENU MIDI', '37,00 €'], ['Total HT', '33,64 €'], ['TVA 10%', '3,36 €'], ['Total TTC', '37,00 €'], 'Le 05/07/2026 à 14:02'])).toMatchObject({ total: 3700, date: '2026-07-05' });
    expect(
      read(['MERCADONA, S.A.', ['1 SALMON', '9,63'], ['1 DETERGENTE', '6,20'], ['TOTAL (€)', '15,83'], ['TARJETA BANCARIA', '15,83'], ['IVA', 'BASE IMPONIBLE (€)', 'CUOTA (€)'], ['TOTAL', '13,87  1,96']]),
    ).toMatchObject({ description: 'Mercadona', total: 1583, category: 'groceries' });
  });

  it('Switzerland: francs, also when the euros are printed too', () => {
    expect(read(['COOP PRONTO', ['Sandwich', '8.90'], ['Wasser', '2.50'], ['Total CHF', '11.40'], ['Total EUR', '12.20'], ['Mastercard CHF', '11.40']])).toMatchObject({
      total: 1140, currency: 'CHF',
    });
  });
});

describe('never a wrong total', () => {
  const total = (rows: PrintedRow[], photo?: Parameters<typeof read>[1]) => {
    const receipt = read(rows, photo);
    return receipt && [receipt.total, ...receipt.warnings];
  };
  const BASE: PrintedRow[] = ['BAR SPORT', 'P.IVA 10987654321', '11/12/2026 08:12'];

  it('two receipts on one photo', () => {
    expect(total([...BASE, ['MARGHERITA', '22,00'], ['TOTALE', '22,00'], ['DIAVOLA', '31,50'], ['TOTALE', '31,50']])).toEqual([null, 'total-unclear']);
  });

  it('a second total that could not be read', () => {
    expect(total([...BASE, ['MARGHERITA', '22,00'], ['TOTALE', '22,00'], 'TAVOLO 4', 'TOTALE', 'GRAZIE'])).toEqual([null, 'total-unclear']);
  });

  it('the total and what was paid are different', () => {
    expect(total([...BASE, ['TOTALE', '12,80'], ['IMPORTO PAGATO', '12,50']])).toEqual([null, 'total-unclear']);
    expect(total([...BASE, ['TOTALE', '12,80'], ['CONTANTI', '20,00'], ['RESTO', '7,50']])).toEqual([null, 'total-unclear']);
  });

  it('the prices add up to something else', () => {
    expect(total([...BASE, ['CAFFE', '1,20'], ['SPREMUTA', '3,50'], ['TOTALE', '4,10']])).toEqual([null, 'total-unclear']);
  });

  it('a reading the reader was not sure of, unless something confirms it', () => {
    const unsure: PrintedRow = { text: ['TOTALE', '12,50'], confidence: 0.6 };
    expect(total([...BASE, unsure])).toEqual([null, 'total-unclear']);
    expect(total([...BASE, unsure, ['BANCOMAT', '12,50']])).toEqual([1250]);
  });

  it('digits that had to be put right, unless something confirms them', () => {
    expect(total([...BASE, ['TOTALE', 'I2,5O']])).toEqual([null, 'total-unclear']);
    expect(total([...BASE, ['TOTALE', 'I2,5O'], ['CONTANTI', '20,00'], ['RESTO', '7,50']])).toEqual([1250]);
    expect(total([...BASE, ['TOTALE', '12 50'], ['BANCOMAT', '12,50']])).toEqual([1250]);
  });

  it('a last digit that could not be read', () => {
    expect(total([...BASE, ['TOTALE', '12,5₴'], ['BANCOMAT', '12,50']])).toEqual([1250]);
    expect(total([...BASE, ['TOTALE', '12,5₴']])).toEqual([null, 'total-unclear']);
  });

  it('refunds', () => {
    expect(total([...BASE, ['MAGLIA', '-24,90'], ['TOTALE COMPLESSIVO', '-24,90'], ['RIMBORSO CARTA', '-24,90']])).toEqual([null, 'refund']);
    expect(total([...BASE, 'emesso per RESO MERCE', ['MAGLIA', '24,90'], ['TOTALE COMPLESSIVO', '24,90']])).toEqual([null, 'refund']);
  });

  it('no total at all', () => {
    expect(total([...BASE, ['CAFFE', '1,20'], ['SPREMUTA', '3,50']])).toEqual([null]);
    expect(total([...BASE, ['SALDO PUNTI', '12,50'], ['PUNTI', '3,50']])).toEqual([null]);
  });

  it('more than the app accepts', () => {
    expect(total([...BASE, ['TOTALE', '100.000,00']])).toEqual([10_000_000]);
    expect(total([...BASE, ['TOTALE', '100.000,01']])).toEqual([null, 'total-unclear']);
  });

  // Curled paper moves all prices one row up or down. Every one of these is either right or empty.
  it.each([-1, -0.8, -0.6, -0.4, -0.2, 0.2, 0.4, 0.6, 0.8, 1])('paper curled by %p rows', (curl) => {
    const receipts: PrintedRow[][] = [
      SUPERMARKET,
      [...BASE, ['CAFFE', '1,20'], ['SPREMUTA', '3,50'], ['TOTALE', '4,70'], ['CONTANTI', '10,00'], ['RESTO', '5,30'], 'GRAZIE'],
      [...BASE, ['MENU', '15,00'], ['TOTALE', '15,00'], ['DI CUI IVA', '1,36'], ['CONTANTI', '20,00'], ['RESTO', '5,00']],
    ];
    for (const tilt of [-6, -2, 0, 3, 7]) {
      const found = receipts.map((rows) => read(rows, { curl, tilt })?.total ?? null);
      expect([1364, null]).toContain(found[0]);
      expect([470, null]).toContain(found[1]);
      expect([1500, null]).toContain(found[2]);
    }
  });
});

describe('the photo', () => {
  it.each([-10, -4, 4, 10, 90, 180])('turned %p degrees reads the same', (tilt) => {
    expect(read(SUPERMARKET, { tilt })).toEqual(read(SUPERMARKET));
  });

  it('the total in large letters with the amount under it', () => {
    expect(
      read(['ZARA', 'P.IVA 11209550158', ['CAMICIA', '39,95'], ['PANTALONE', '49,90'], { text: 'TOTALE', size: 1.5 }, { text: ['', '89,85 EUR'], size: 1.5 }]),
    ).toMatchObject({ total: 8985, category: 'shopping' });
  });

  it('several pages are one receipt', () => {
    const pages = [SUPERMARKET.slice(0, 11), SUPERMARKET.slice(11)].map((rows) => photoOf(rows));
    expect(parseReceipt(pages, TODAY)).toEqual(read(SUPERMARKET));
    // The same part on both pages doesn't matter either.
    expect(parseReceipt([photoOf(SUPERMARKET), photoOf(SUPERMARKET.slice(13))], TODAY)?.total).toBe(1364);
  });
});

describe('not a receipt', () => {
  it.each<[string, PrintedRow[]]>([
    ['nothing', []],
    ['a letter', ['Dear neighbours,', 'the lift will be out of order next week.', 'Kind regards,', 'The building manager']],
    ['a menu', [{ text: 'Antipasti', size: 1.5 }, ['Bruschetta', '6'], ['Burrata', '11']]],
    ['a ticket with only a date', ['CONCERTO', '12/12/2026 21:00']],
  ])('%s', (_, rows) => {
    expect(read(rows)).toBeNull();
  });
});
