const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, एक: 1, दो: 2, तीन: 3, चार: 4, पांच: 5, पाँच: 5, दोन: 2, पाच: 5 };

/** "Four. The fan was loud." → rating 4 and the rest as the comment (survey S10, by voice). */
export function splitSpokenFeedback(text: string): { rating: number | null; comment: string } {
  const m = text.trim().match(/^(?:i\s+(?:give|rate)\s+(?:it\s+)?)?([1-5१-५]|[\p{L}\p{M}]+)(?:\s*(?:out\s+of\s+(?:5|five)|stars?|\/\s*5))?[.,!।]?\s*(.*)$/su);
  if (m) {
    const word = m[1]!.replace(/[१-५]/u, (d) => String(d.charCodeAt(0) - 0x966)).toLowerCase();
    const n = /^[1-5]$/.test(word) ? Number(word) : NUMBER_WORDS[word];
    if (n) return { rating: n, comment: m[2]!.trim() };
  }
  return { rating: null, comment: text.trim() };
}
