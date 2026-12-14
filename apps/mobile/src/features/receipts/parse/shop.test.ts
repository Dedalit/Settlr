import { pageRows } from './rows';
import { findShop, tidyName } from './shop';
import { type PrintedRow, photoOf } from './test-receipt';

const shop = (...rows: PrintedRow[]) => findShop(pageRows(photoOf([...rows, ['TOTALE', '12,50']])));

it.each([
  ['ESSELUNGA S.P.A.', 'Esselunga'],
  ['TRATTORIA DA GINO S.R.L.', 'Trattoria da Gino'],
  ['HOTEL BELVEDERE ***', 'Hotel Belvedere'],
  ['FERRAMENTA COLOMBO SNC', 'Ferramenta Colombo'],
  ['LA CANTINA DELL’ORSO', 'La Cantina dell’Orso'],
  ["JOE'S DINER", "Joe's Diner"],
  ['GASTHAUS ZUM LÖWEN GMBH', 'Gasthaus zum Löwen'],
  ['CAFFÈ DEL TEATRO', 'Caffè del Teatro'],
  ["McDonald's", "McDonald's"],
  ['Café Prückel', 'Café Prückel'],
  ['  *** BAR SPORT *** ', 'Bar Sport'],
  ['12', null],
])('%p becomes %p', (text, expected) => {
  expect(tidyName(text)).toBe(expected);
});

it('cuts very long names', () => {
  const name = tidyName('RISTORANTE '.repeat(12));
  expect(name).toHaveLength(80);
  expect(name?.endsWith('…')).toBe(true);
});

it('is the large text at the top', () => {
  expect(shop('IL TUO NEGOZIO DI FIDUCIA', { text: 'CARTOLERIA BLU', size: 1.8 }, 'VIA ROMA 1')).toEqual({
    description: 'Cartoleria Blu',
    category: 'shopping',
  });
});

it('skips the address, numbers, greetings and the kind of document', () => {
  expect(
    shop('BENVENUTI', 'DOCUMENTO COMMERCIALE', 'VIA DEI TIGLI 12', '20100 MILANO', 'P.IVA 01234567890', 'TEL 02 5550123', 'www.example.it', '05/12/2026', 'LA BOTTEGA').description,
  ).toBe('La Bottega');
  expect(shop('NEXI', 'ACQUISTO', 'OSTERIA DEL PORTO').description).toBe('Osteria del Porto');
});

it('puts a name in two rows together', () => {
  expect(shop('OSTERIA', 'VECCHIO POZZO', 'VIA DANTE 9').description).toBe('Osteria Vecchio Pozzo');
});

it('prefers the shop over its owner', () => {
  expect(shop('ALFA GESTIONI SRL', 'LA BOTTEGA').description).toBe('La Bottega');
  expect(shop('ALFA GESTIONI SRL', 'VIA ROMA 1').description).toBe('Alfa Gestioni');
});

it.each([
  [['ESSELUNGA S.P.A.'], 'Esselunga', 'groceries'],
  [['ALFA MARKET SRL', 'CONAD CITY'], 'Conad City', 'groceries'],
  [['LIDL ITALIA SRL'], 'Lidl', 'groceries'],
  [['COOP'], 'Coop', 'groceries'],
  [['AUTOGRILL ITALIA S.P.A.'], 'Autogrill', 'food'],
  [['Q8easy'], 'Q8', 'transport'],
  [['IKEA ITALIA RETAIL S.R.L.'], 'IKEA', 'shopping'],
  [['TRENITALIA S.p.A.'], 'Trenitalia', 'transport'],
])('knows the chain %p', (rows, description, category) => {
  expect(shop(...rows)).toEqual({ description, category });
});

it("doesn't see a chain in other words", () => {
  expect(shop('CANTINA SOCIALE SOC. COOP.').description).toBe('Cantina Sociale');
  expect(shop('LA COIN ROUGE').description).toBe('La Coin Rouge');
});

it.each([
  ['RISTORANTE IL GABBIANO', 'food'],
  ['PIZZERIA VESUVIO', 'food'],
  ['BAR CENTRALE', 'food'],
  ['FARMACIA SAN MARCO', 'health'],
  ['SUPERMERCATO IL GIRASOLE', 'groceries'],
  ['HOTEL BELVEDERE', 'accommodation'],
  ['TAXI 8585', 'transport'],
  ['PARCHEGGIO STAZIONE', 'transport'],
  ['CINEMA ODEON', 'entertainment'],
  ['STUDIO ROSSI', null],
])('%s is %s', (name, category) => {
  expect(shop(name).category).toBe(category);
});

it('also learns the category from the rest of the receipt', () => {
  expect(shop('DA MARIO', 'TAVOLO 7').category).toBe('food');
  expect(shop('STAZIONE 4512', 'GASOLIO').category).toBe('transport');
  expect(shop('VILLA ROSA', ['TASSA DI SOGGIORNO', '4,00']).category).toBe('accommodation');
});

it('is null when the top has no name', () => {
  expect(shop('P.IVA 01234567890', 'VIA ROMA 1')).toEqual({ description: null, category: null });
});
