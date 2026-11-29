import { expect, test, type Page } from '@playwright/test';

/** Group A fixes in a real browser: confirm before deleting a paragraph (A7), "repeat that" (A6),
 *  recovery says where you were (A5), and the recording notice on the join page (A2). */

const stamp = Date.now();

async function quietSpeech(page: Page) {
  await page.addInitScript(() => {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.speak = (u: SpeechSynthesisUtterance) => {
      setTimeout(() => u.onend?.(new SpeechSynthesisEvent('end', { utterance: u })), 5);
    };
  });
}

test('delete-paragraph confirmation, repeat that, and where-you-were on recovery', async ({ browser }) => {
  const teacher = await (await browser.newContext()).newPage();
  await teacher.goto('/teacher/sign-in');
  await teacher.getByRole('button', { name: 'New here? Create an account' }).click();
  await teacher.getByLabel('Your name').fill('Group A');
  await teacher.getByLabel('Email').fill(`groupa.${stamp}@lekhak.test`);
  await teacher.getByLabel('Password').fill(`groupa-pass-${stamp}`);
  await teacher.getByRole('button', { name: 'Create account' }).click();
  await expect(teacher).toHaveURL(/\/teacher$/);
  const code = await teacher.evaluate(async () => {
    const csrf = decodeURIComponent(document.cookie.match(/(?:^|;\s*)lekhak_csrf=([^;]+)/)![1]!);
    const post = (u: string, b: unknown) =>
      fetch(u, { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf }, body: JSON.stringify(b) }).then((r) => r.json());
    await post('/api/teacher/students', { name: 'Aarti', rollNumber: '12', language: 'en-IN' });
    const paper = await post('/api/teacher/papers', {
      title: 'History', subject: 'History', generateTerms: false,
      questions: [{ text: 'Give two reasons for the decline of the Mughal Empire.', marks: 2, lang: 'en-IN' }],
    });
    const exam = await post('/api/teacher/exams', {
      title: 'Group A', paperId: paper.id,
      rules: { durationMinutes: 30, extraTimeMinutes: 0, strictMode: false, allowKeyboard: true, allowFormulas: true, lockScreen: false, practice: false },
    });
    await post(`/api/teacher/exams/${exam.id}/status`, { status: 'open' });
    return exam.joinCode as string;
  });

  const page = await (await browser.newContext()).newPage();
  await quietSpeech(page);
  await page.goto('/join');
  await expect(page.getByText(/each recording is kept, locked so only your teacher can play it/)).toBeVisible(); // A2
  const fields = page.locator('main input');
  await fields.nth(0).fill(code);
  await fields.nth(1).fill('12');
  await page.getByRole('button', { name: 'Join exam' }).click();
  await page.getByRole('button', { name: 'Keyboard' }).click();
  const box = page.getByPlaceholder('Type a sentence, or /replace Akbar with Aurangzeb');
  const message = page.locator('.dock-message');
  const say = async (text: string) => {
    await box.fill(text);
    await box.press('Enter');
  };

  await say('The rulers were weak.');
  await say('/new paragraph');
  await say('Taxes were high. Farmers were poor.');
  await expect(page.locator('.sentence', { hasText: 'Farmers were poor.' })).toBeVisible();

  // A7: a paragraph is not deleted until the student says yes.
  await say('/delete paragraph');
  await expect(message).toHaveText(/Delete this paragraph and its 2 sentences\? Hold the key and say yes, or no\./);
  await expect(page.locator('.sentence', { hasText: 'Farmers were poor.' })).toBeVisible();
  // A6: "repeat that" repeats what Lekhak said last (here, the question it just asked).
  await say('/repeat that');
  await expect(message).toHaveText(/Delete this paragraph and its 2 sentences\?/);
  await say('/no');
  await expect(message).toHaveText('Cancelled.');
  await expect(page.locator('.sentence', { hasText: 'Farmers were poor.' })).toBeVisible();
  await say('/delete paragraph');
  await say('/yes');
  await expect(page.locator('.sentence', { hasText: 'Farmers were poor.' })).toHaveCount(0);
  await expect(page.locator('.sentence', { hasText: 'The rulers were weak.' })).toBeVisible();

  // A5: after a reload, Lekhak says where the student was and how much time is left.
  await expect(page.locator('.pill', { hasText: 'Saved to server' })).toBeVisible();
  await page.reload();
  await expect(message).toHaveText(/^Welcome back\. Your work is restored: 1 sentence\. End of the answer\. Paragraph 1, sentence 1 of 1\. \d+ minutes left\.$/);
});
