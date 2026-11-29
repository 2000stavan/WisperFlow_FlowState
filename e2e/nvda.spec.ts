import { expect, test, type Page } from '@playwright/test';

/**
 * A walk through the student's exam for a screen-reader check (TASKS 9.4). Runs only with
 * NVDA_WALKTHROUGH=1, headed, slowly, using the keyboard like a blind student, while NVDA runs with its
 * speech logged. Each step prints a time-stamped marker, so NVDA's log can be lined up with what happened.
 *
 *   NVDA_WALKTHROUGH=1 PW_HEADED=1 npx playwright test e2e/nvda.spec.ts
 */
test.skip(process.env.NVDA_WALKTHROUGH !== '1', 'screen-reader walk-through: set NVDA_WALKTHROUGH=1');

const stamp = Date.now();
const mark = (step: string) => console.log(`STEP ${new Date().toISOString()} ${step}`);
const settle = (page: Page) => page.waitForTimeout(2500); // give the screen reader time to speak

test('student exam with the keyboard, for NVDA', async ({ browser, request }) => {
  test.setTimeout(180_000);
  // Teacher set-up through the API (not what is being checked).
  const teacher = await browser.newContext();
  const t = await teacher.newPage();
  await t.goto('/teacher/sign-in');
  await t.getByRole('button', { name: 'New here? Create an account' }).click();
  await t.getByLabel('Your name').fill('NVDA Teacher');
  await t.getByLabel('Email').fill(`nvda.${stamp}@lekhak.test`);
  await t.getByLabel('Password').fill(`nvda-pass-${stamp}`);
  await t.getByRole('button', { name: 'Create account' }).click();
  await expect(t).toHaveURL(/\/teacher$/);
  const code = await t.evaluate(async () => {
    const csrf = decodeURIComponent(document.cookie.match(/(?:^|;\s*)lekhak_csrf=([^;]+)/)![1]!);
    const post = (u: string, b: unknown) =>
      fetch(u, { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf }, body: JSON.stringify(b) }).then((r) => r.json());
    await post('/api/teacher/students', { name: 'Aarti', rollNumber: '12', language: 'en-IN' });
    const paper = await post('/api/teacher/papers', {
      title: 'History', subject: 'History', generateTerms: false,
      questions: [{ text: 'Give two reasons for the decline of the Mughal Empire.', marks: 2, lang: 'en-IN' }],
    });
    const exam = await post('/api/teacher/exams', {
      title: 'Screen reader check', paperId: paper.id,
      rules: { durationMinutes: 30, extraTimeMinutes: 0, strictMode: false, allowKeyboard: true, allowFormulas: true, lockScreen: false, practice: false },
    });
    await post(`/api/teacher/exams/${exam.id}/status`, { status: 'open' });
    return exam.joinCode as string;
  });
  await teacher.close();
  void request;

  const student = await browser.newContext();
  const page = await student.newPage();
  if (process.env.NVDA_MODE === 'reader') {
    // The student chose "Speech: my screen reader" on an earlier visit.
    await page.addInitScript(() => localStorage.setItem('lekhak:prefs', JSON.stringify({ screenReader: true })));
  }
  await page.bringToFront();
  mark('open join page');
  await page.goto('/join');
  await settle(page);
  mark('tab to exam code');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await settle(page);
  mark('focus code field and type the code');
  await page.locator('main input').nth(0).focus();
  await page.keyboard.type(code, { delay: 80 });
  await settle(page);
  mark('tab to roll number and type it');
  await page.keyboard.press('Tab');
  await page.keyboard.type('12', { delay: 80 });
  await settle(page);
  mark('press Enter to join');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/exam$/);
  await settle(page);
  mark('open the keyboard box');
  await page.getByRole('button', { name: 'Keyboard' }).focus();
  await settle(page);
  await page.keyboard.press('Enter');
  await settle(page);
  const box = page.getByPlaceholder('Type a sentence, or /replace Akbar with Aurangzeb');
  mark('type a sentence and press Enter');
  await box.focus();
  await page.keyboard.type('The later Mughal rulers were weak.', { delay: 30 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(5000);
  mark('replace weak with feeble');
  await page.keyboard.type('/replace weak with feeble', { delay: 30 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(5000);
  mark('add a diagram box');
  await page.keyboard.type('/add box Sun', { delay: 30 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(5000);
  mark('submit');
  await page.keyboard.type('/submit', { delay: 30 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(5000);
  mark('yes');
  await page.keyboard.type('/yes', { delay: 30 });
  await page.keyboard.press('Enter');
  await expect(page.getByText('Submitted. Your teacher has your answers.')).toBeVisible();
  await page.waitForTimeout(4000);
  mark('done');
  await student.close();
});
