// src/lib/articles.ts — S50. "A army doctor", "a American businessman", "A
// out-of-work writer": three cards of ten in the Books check (2026-12-28)
// had the wrong "a". The writer is told plain English; this is the
// guarantee (charter §2.12). Pure, both bundles.
//
// Only "a" → "an", and only where no reader would argue: a word that starts
// with a vowel you hear. "A one-armed man", "a European", "a unicorn" stay.
// A capital A counts only where a sentence starts ("Plan A is" stays).

// The word after "a": a vowel letter that sounds like one.
const takesAn = (word: string): boolean => {
  const w = word.toLowerCase();
  if (!/^[aeiou][a-z]/.test(w)) return false;
  if (/^(?:eu|ew|on(?:e|ce)(?![a-z])|ouija|oui)/.test(w)) return false;
  // "u" is heard as "you" more often than not: only the plain "uh" words.
  if (w[0] === "u") return /^(?:un(?!i|a(?:nim|ry))|up|ug|um|ul(?!u)|us(?:h|ur)|ut(?:t|m))/.test(w);
  return true;
};

export function fixArticles(text: string): string {
  if (!text) return text;
  return text.replace(/(^|[\s("'\u201C\u2018\u2014\u2013-])(a|A) (["'\u201C\u2018]?)([A-Za-z]+)/g, (all, before: string, a: string, quote: string, word: string, at: number) => {
    if (!takesAn(word)) return all;
    if (a === "A") {
      const lead = text.slice(0, at + before.length).replace(/["'\u201C\u2018\u201D\u2019)(\s]+$/, "");
      if (lead && !/[.!?\u2026:]$/.test(lead)) return all;
    } else if (/^[A-Z]{2,}$/.test(word)) {
      return all; // "a UFO", "a USB stick": said letter by letter
    }
    return `${before}${a}n ${quote}${word}`;
  });
}
