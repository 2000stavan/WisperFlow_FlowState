import type { ExamRules } from '@lekhak/contracts';

/**
 * Survey S6: a ready-made mock exam, so a student can try Lekhak before the real one. Practice mode is on, so
 * Lekhak walks them through each command once, and the screen isn't locked.
 */
export const MOCK_PAPER = {
  title: 'Mock exam: try Lekhak',
  subject: 'Practice',
  generateTerms: false,
  questions: [
    {
      text: 'Describe your school in about 50 words: its name, where it is, and what you like about it.',
      marks: 5,
      lang: 'en-IN' as const,
      terms: [],
      words: 50,
    },
    {
      text: 'Give two reasons why water is important for plants. Then write the formula for the area of a circle.',
      marks: 5,
      lang: 'en-IN' as const,
      terms: ['photosynthesis', 'chlorophyll', 'transpiration'],
    },
  ],
};

export const MOCK_RULES: ExamRules = {
  durationMinutes: 20,
  extraTimeMinutes: 0,
  strictMode: false,
  allowKeyboard: true,
  allowFormulas: true,
  lockScreen: false,
  practice: true,
};
