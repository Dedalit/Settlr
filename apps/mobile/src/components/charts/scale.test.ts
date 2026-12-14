import { formatAxisEuros, niceAxis } from './scale';

describe('niceAxis', () => {
  it('picks the smallest round step that fits in at most five sections', () => {
    expect(niceAxis(199.13)).toEqual({ max: 200, step: 50, sections: 4 });
    expect(niceAxis(2081.4)).toEqual({ max: 2500, step: 500, sections: 5 });
    expect(niceAxis(80.33)).toEqual({ max: 100, step: 20, sections: 5 });
    expect(niceAxis(4000)).toEqual({ max: 4000, step: 1000, sections: 4 });
    expect(niceAxis(610)).toEqual({ max: 800, step: 200, sections: 4 });
  });

  it('keeps the top on a value that is exactly a step', () => {
    expect(niceAxis(200)).toEqual({ max: 200, step: 50, sections: 4 });
    expect(niceAxis(50)).toEqual({ max: 50, step: 10, sections: 5 });
  });

  it('uses whole euros and at least two sections for small values', () => {
    expect(niceAxis(1)).toEqual({ max: 2, step: 1, sections: 2 });
    expect(niceAxis(0.4)).toEqual({ max: 2, step: 1, sections: 2 });
    expect(niceAxis(3.2)).toEqual({ max: 4, step: 1, sections: 4 });
  });

  it('gives an empty chart an axis', () => {
    expect(niceAxis(0)).toEqual({ max: 4, step: 1, sections: 4 });
    expect(niceAxis(Number.NaN)).toEqual({ max: 4, step: 1, sections: 4 });
  });

  it('respects a different section limit', () => {
    expect(niceAxis(2081.4, 4)).toEqual({ max: 3000, step: 1000, sections: 3 });
  });
});

// Intl puts a no-break space between the amount and a trailing € sign.
const nbsp = (text: string) => text.replace(/ /g, '\u00a0');

describe('formatAxisEuros', () => {
  it('formats whole euros in the locale', () => {
    expect(formatAxisEuros(200, 'en-US')).toBe('€200');
    expect(formatAxisEuros(0, 'en-US')).toBe('€0');
    expect(formatAxisEuros(1500, 'de-DE')).toBe(nbsp('1.500 €'));
  });

  it('shortens ten thousand and more', () => {
    expect(formatAxisEuros(12_000, 'en-US')).toBe('€12k');
    expect(formatAxisEuros(25_000, 'de-DE')).toBe(nbsp('25k €'));
  });
});
