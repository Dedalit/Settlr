/**
 * Upper case without accents, for comparing words. Digits that a reader confuses with letters are
 * put right inside words ("T0TALE" is "TOTALE"), never in numbers.
 */
export function plain(text: string): string {
  return text
    .toUpperCase()
    .replace(/ß/g, 'SS')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’`´]/g, "'")
    .replace(/[A-Z0-9|]+/g, (word) => {
      const letters = word.replace(/[^A-Z]/g, '').length;
      if (letters < 3 || letters < word.length - 2) return word;
      return word.replace(/0/g, 'O').replace(/[1|]/g, 'I').replace(/5/g, 'S').replace(/8/g, 'B');
    });
}

/** The words of a text, compared with `hasPhrase`. "T O T A L E" is one word. */
export function wordsOf(text: string): string[] {
  return plain(text)
    .replace(/(?<![A-Z])(?:[A-Z] ){3,}[A-Z](?![A-Z])/g, (spaced) => spaced.replace(/ /g, ''))
    .replace(/(?<=\b[A-Z])\.(?=[A-Z]\b)/g, '')
    .split(/[^A-Z0-9&%]+/)
    .filter(Boolean);
}

/** True when the words of the phrase follow each other. */
export function hasPhrase(words: readonly string[], phrase: string): boolean {
  const wanted = phrase.split(' ');
  return words.some((_, start) => wanted.every((word, i) => words[start + i] === word));
}

export function hasAny(words: readonly string[], phrases: readonly string[]): boolean {
  return phrases.some((phrase) => hasPhrase(words, phrase));
}

/**
 * Corrects one misread letter in longer words: "TOTALF" is "TOTALE". Words that are in the
 * dictionary themselves stay, because some are one letter apart ("IMPORTE" and "IMPOSTE").
 */
export function corrected(words: readonly string[], dictionary: ReadonlySet<string>): string[] {
  return words.map((read) => {
    if (read.length < 6 || dictionary.has(read)) return read;
    for (const word of dictionary) {
      // A dropped or added letter only in still longer words: "PUNTE" isn't "PUNKTE".
      const shortest = Math.min(read.length, word.length);
      if (shortest >= (read.length === word.length ? 6 : 7) && oneApart(read, word)) return word;
    }
    return read;
  });
}

export function dictionaryOf(phrases: readonly string[]): ReadonlySet<string> {
  return new Set(phrases.flatMap((phrase) => phrase.split(' ')));
}

/** At most one letter was misread, dropped or added. */
function oneApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < Math.min(a.length, b.length) - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return Math.max(a.length, b.length) - start - end <= 1;
}

/** The reader sometimes turns the end of a line into letters that aren't there: "12,50łŚ", "NEXIù". */
export function withoutStrayEnd(text: string): string {
  return text.replace(/(?<=\d)[^\x00-\x7f€£¥°²³%]+$/u, '').replace(/(?<=\p{Lu}{2})(?=[^\x00-\x7f])\p{Ll}[^\x00-\x7f]*$/u, '');
}
