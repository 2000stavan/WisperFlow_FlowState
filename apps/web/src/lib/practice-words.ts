import type { QuestionPaper } from '@lekhak/contracts';

export const MAX_WORDS = 10;

/** Up to 10 subject words from the paper, each once, with the language of its question. */
export function practiceWords(paper: QuestionPaper): { term: string; lang: QuestionPaper['questions'][number]['lang'] }[] {
  const seen = new Set<string>();
  const out: { term: string; lang: QuestionPaper['questions'][number]['lang'] }[] = [];
  for (const q of paper.questions) {
    for (const term of q.terms) {
      const key = term.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push({ term, lang: q.lang });
    }
  }
  // Names and longer terms first: those are the ones recognition gets wrong.
  return out.sort((a, b) => Number(/^\p{Lu}/u.test(b.term)) - Number(/^\p{Lu}/u.test(a.term)) || b.term.length - a.term.length).slice(0, MAX_WORDS);
}
