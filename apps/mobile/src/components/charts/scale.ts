// Value axes for the charts: round steps and short euro labels in the device locale.

/**
 * A value axis in whole euros: the smallest round step (1, 2, 2.5 or 5 × 10ⁿ) that covers `max`
 * in at most `maxSections` sections. An empty chart still gets an axis (0 to 4).
 */
export function niceAxis(maxEuros: number, maxSections = 5): { max: number; step: number; sections: number } {
  if (!Number.isFinite(maxEuros) || maxEuros <= 0) return { max: 4, step: 1, sections: 4 };
  let magnitude = 10 ** Math.floor(Math.log10(maxEuros / maxSections));
  for (;;) {
    for (const factor of [1, 2, 2.5, 5]) {
      // Whole euros only: axis labels never need decimals.
      const step = Math.max(1, Math.round(factor * magnitude));
      // At least two sections, so there's a line between the baseline and the top.
      const sections = Math.max(2, Math.ceil(maxEuros / step - 1e-9));
      if (sections <= maxSections) return { max: step * sections, step, sections };
    }
    magnitude *= 10;
  }
}

const axisFormatters = new Map<string, Intl.NumberFormat>();

/** An axis label in whole euros in the device locale, shortened from 10,000 on ("€12k"). */
export function formatAxisEuros(euros: number, locale: string): string {
  const thousands = Math.abs(euros) >= 10_000;
  const value = thousands ? Math.round(euros / 1000) : Math.round(euros);
  let formatter = axisFormatters.get(locale);
  if (!formatter) {
    try {
      formatter = new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: 'EUR',
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      });
    } catch {
      formatter = new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'EUR',
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      });
    }
    axisFormatters.set(locale, formatter);
  }
  const text = formatter.format(value);
  return thousands ? text.replace(/(\d)(?!.*\d)/, '$1k') : text;
}
