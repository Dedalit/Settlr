import {
  MAX_CENTS,
  centsToEuros,
  eurosToCents,
  formatAmountForInput,
  formatMoney,
  parseAmount,
  splitEvenly,
  sumCents,
} from './money';

describe('eurosToCents', () => {
  it.each([
    [0, 0],
    [12.34, 1234],
    [0.1 + 0.2, 30],
    [1.005, 101],
    [2.675, 268],
    [-12.5, -1250],
    [-0.001, 0],
    [19.99, 1999],
  ])('%p -> %p', (euros, cents) => {
    expect(eurosToCents(euros)).toBe(cents);
  });

  it('never returns -0', () => {
    expect(Object.is(eurosToCents(-0.004), 0)).toBe(true);
  });

  it('rejects non-finite values', () => {
    expect(() => eurosToCents(Number.NaN)).toThrow(RangeError);
    expect(() => eurosToCents(Infinity)).toThrow(RangeError);
  });
});

describe('centsToEuros', () => {
  it('converts back exactly for JSON', () => {
    expect(centsToEuros(1234)).toBe(12.34);
    expect(JSON.stringify({ amount: centsToEuros(1999) })).toBe('{"amount":19.99}');
  });

  it('rejects fractional cents', () => {
    expect(() => centsToEuros(12.5)).toThrow(RangeError);
  });
});

describe('parseAmount', () => {
  it.each([
    ['12', 1200],
    ['12,5', 1250],
    ['12.5', 1250],
    ['12,50', 1250],
    ['12.50', 1250],
    ['0,05', 5],
    [',5', 50],
    ['12,', 1200],
    ['€ 12,50', 1250],
    ['12,50 €', 1250],
    [' 7 ', 700],
    ['1.234', 123400],
    ['1,234', 123400],
    ['1.234,56', 123456],
    ['1,234.56', 123456],
    ['1 234,56', 123456],
    ['1 234,56', 123456],
    ['1.000.000', 100000000],
    ['1,000,000.99', 100000099],
    ['0', 0],
  ])('%p -> %p', (input, cents) => {
    expect(parseAmount(input)).toBe(cents);
  });

  it.each([
    [''],
    ['   '],
    [','],
    ['.'],
    ['abc'],
    ['-5'],
    ['+5'],
    ['12,345,6'],
    ['1.2345'],
    ['12.345,6.7'],
    ['1.23.4'],
    ['1.234.56'],
    ['1234.567'],
    ['12,3,4'],
    ['1,234.567'],
    ['1.234,567'],
    ['5e3'],
    ['100000000'],
  ])('%p -> null', (input) => {
    expect(parseAmount(input)).toBeNull();
  });

  it('accepts the maximum and nothing above it', () => {
    expect(parseAmount('99.999.999,99')).toBe(MAX_CENTS);
    expect(parseAmount('99999999,99')).toBe(MAX_CENTS);
    expect(parseAmount('100000000')).toBeNull();
  });
});

describe('formatAmountForInput', () => {
  it('uses the given decimal separator without grouping', () => {
    expect(formatAmountForInput(123456)).toBe('1234,56');
    expect(formatAmountForInput(123456, '.')).toBe('1234.56');
    expect(formatAmountForInput(5)).toBe('0,05');
    expect(formatAmountForInput(-1250)).toBe('-12,50');
  });

  it('round-trips through parseAmount', () => {
    for (const cents of [0, 1, 99, 100, 1250, 123456, MAX_CENTS]) {
      expect(parseAmount(formatAmountForInput(cents, ','))).toBe(cents);
      expect(parseAmount(formatAmountForInput(cents, '.'))).toBe(cents);
    }
  });
});

describe('formatMoney', () => {
  const normalize = (text: string) => text.replace(/[  ]/g, ' ');

  it('formats euros for the locale', () => {
    expect(normalize(formatMoney(123456, { locale: 'en-US' }))).toBe('€1,234.56');
    expect(normalize(formatMoney(12345678, { locale: 'it-IT' }))).toBe('123.456,78 €');
    expect(normalize(formatMoney(123456, { locale: 'de-DE' }))).toBe('1.234,56 €');
    expect(normalize(formatMoney(5, { locale: 'en-IE' }))).toBe('€0.05');
  });

  it('supports explicit signs', () => {
    expect(normalize(formatMoney(-1250, { locale: 'en-US' }))).toBe('-€12.50');
    expect(normalize(formatMoney(1250, { locale: 'en-US', signDisplay: 'always' }))).toBe('+€12.50');
    expect(normalize(formatMoney(-1250, { locale: 'en-US', signDisplay: 'never' }))).toBe('€12.50');
  });

  it('falls back to English for an unknown locale tag', () => {
    expect(normalize(formatMoney(100, { locale: 'not a locale!' }))).toBe('€1.00');
  });

  it('rejects fractional cents', () => {
    expect(() => formatMoney(1.5, { locale: 'en-US' })).toThrow(RangeError);
  });
});

describe('splitEvenly', () => {
  it('splits exactly, extra cents first', () => {
    expect(splitEvenly(1000, 3)).toEqual([334, 333, 333]);
    expect(splitEvenly(1001, 3)).toEqual([334, 334, 333]);
    expect(splitEvenly(2, 3)).toEqual([1, 1, 0]);
    expect(splitEvenly(1200, 4)).toEqual([300, 300, 300, 300]);
    expect(splitEvenly(-1000, 3)).toEqual([-334, -333, -333]);
  });

  it('always adds up to the total', () => {
    for (const total of [1, 7, 99, 1000, 12345, 99999]) {
      for (let count = 1; count <= 12; count++) {
        const shares = splitEvenly(total, count);
        expect(shares).toHaveLength(count);
        expect(sumCents(shares)).toBe(total);
        expect(Math.max(...shares) - Math.min(...shares)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('rejects invalid input', () => {
    expect(() => splitEvenly(100, 0)).toThrow(RangeError);
    expect(() => splitEvenly(100, 1.5)).toThrow(RangeError);
    expect(() => splitEvenly(10.5, 2)).toThrow(RangeError);
  });
});

describe('sumCents', () => {
  it('adds whole cents and rejects fractions', () => {
    expect(sumCents([])).toBe(0);
    expect(sumCents([10, 20, 30])).toBe(60);
    expect(() => sumCents([10, 0.5])).toThrow(RangeError);
  });
});
