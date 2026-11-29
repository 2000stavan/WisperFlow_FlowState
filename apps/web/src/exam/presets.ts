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

/** 20 minutes per hour, pro rata in whole minutes (rounded up), as the 2025 competitive-exam guidelines put it. */
export function proRataMinutes(durationMinutes: number): number {
  return Math.ceil((durationMinutes * 20) / 60);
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
    // Survey S13. DEPwD Office Memorandum F. No. P-13013/75/2023-Policy-DD-III, 1 Aug 2025, "Revised Comprehensive
    // Guidelines for conducting competitive written public examinations ... for Persons with Disabilities":
    // para 2, they apply ONLY to competitive exams for jobs and admission to professional courses, not to school
    // (board), college or university exams (the 2018 OM stays valid for those); para 6, compensatory time per hour
    // "whether they are using the services of a scribe/reader/lab assistant or not", pro rata for an exam shorter than
    // an hour. The minutes figure in para 6(i) didn't survive text extraction from the PDF; 20 minutes per hour is the
    // figure in the 2018 OM and in DEPwD's letter No. 34-04/2022 of 6 Feb 2026, which also says the 2025 guidelines
    // were in abeyance till 31.03.2026. Check the current status and the exam's own notification before relying on it.
    id: 'builtin:depwd-2025-competitive',
    name: 'Competitive or entrance exam (DEPwD guidelines, 1 Aug 2025)',
    note: 'Extra time of 20 minutes per hour of the exam, pro rata for a shorter exam, with or without a scribe. Only for exams for jobs and professional courses, not school or university exams. These guidelines were put on hold until 31 Mar 2026: check their current status and the exam’s own notification.',
    apply: (r) => ({ ...r, extraTimeMinutes: proRataMinutes(r.durationMinutes) }),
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
