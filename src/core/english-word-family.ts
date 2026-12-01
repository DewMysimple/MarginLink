import { lancasterStemmer } from 'lancaster-stemmer';

/** A search key only. Callers display and link the original spelling. */
export function englishWordFamily(word: string): string | undefined {
  if (!/^[a-z]{3,64}$/i.test(word)) return undefined;
  const lower = word.toLowerCase();
  const stem = lancasterStemmer(lower);
  if (stem.length >= 4) return stem;
  // Lancaster can reduce both "general" and "generous" to "gen". For a
  // three-letter stem accept ordinary endings, including run/runs/running.
  if (stem.length !== 3 || !lower.startsWith(stem)) return undefined;
  const ending = lower.slice(stem.length);
  const inflection = /^(?:s|es|ed|ing|er|ers)$/;
  if (!ending || inflection.test(ending) ||
      (ending[0] === stem[2] && inflection.test(ending.slice(1)))) return stem;
  return undefined;
}
