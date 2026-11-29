import type { ExamRules } from '@lekhak/contracts';

/**
 * Built-in exam-rule presets (audit B6). Only rules we could source are here; board-specific presets
 * (CBSE, Maharashtra SSC/HSC, universities) wait for their official circulars to be checked (audit D4).
 *
 * Source for the extra time: Department of Empowerment of Persons with Disabilities, "Guidelines for
 * conducting written examination for Persons with Benchmark Disabilities", 29 Aug 2018 (corrigendum
 * 8 Feb 2019): compensatory time of not less than 20 minutes per hour of the examination, pro rata, at
 * least 5 minutes and in multiples of 5. A 2022 office memorandum applies the same to candidates with
 * specified disabilities who have difficulty in writing. Check the current circular for a given exam.
 */

/** 20 minutes per hour, pro rata, rounded up to a multiple of 5, at least 5. */
export function compensatoryMinutes(durationMinutes: number): number {
  return Math.max(5, Math.ceil((durationMinutes * 20) / 60 / 5) * 5);
}

export interface BuiltInPreset {
  id: string;
  name: string;
  /** What it does, shown under the picker. */
  note: string;
  apply: (current: ExamRules) => ExamRules;
}

export const BUILT_IN_PRESETS: BuiltInPreset[] = [
  {
    id: 'builtin:depwd-2018',
    name: 'Candidates with disabilities (DEPwD guidelines, 2018)',
    note: 'Extra time of 20 minutes per hour of the exam (rounded up to 5 minutes), as in the Government of India guidelines of 29 Aug 2018. Check your board’s current circular.',
    apply: (r) => ({ ...r, extraTimeMinutes: compensatoryMinutes(r.durationMinutes) }),
  },
  {
    id: 'builtin:language-paper',
    name: 'Language paper (spelling and punctuation assessed)',
    note: 'Strict mode: punctuation only when spoken, and the AI never corrects spelling. No formulas; no typing.',
    apply: (r) => ({ ...r, strictMode: true, allowFormulas: false, allowKeyboard: false }),
  },
  {
    id: 'builtin:practice',
    name: 'Practice run before the real exam',
    note: 'A guided tour of every command first; results are not treated as an exam.',
    apply: (r) => ({ ...r, practice: true, lockScreen: false }),
  },
];
