import { expect, test, type Page } from '@playwright/test';

/**
 * The whole product in a real browser (TASKS 10.1): a teacher signs up, adds a student, writes a paper,
 * creates and opens an exam; the student joins and writes with the keyboard box (typed input: no
 * microphone or Sarvam needed), fixes a word, submits; the teacher's review page verifies the answer.
 */

// Headless Chrome may never finish speaking; the exam page waits for speech, so end each utterance at once.
async function quietSpeech(page: Page) {
  await page.addInitScript(() => {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.speak = (u: SpeechSynthesisUtterance) => {
      setTimeout(() => u.onend?.(new SpeechSynthesisEvent('end', { utterance: u })), 5);
    };
  });
}

const stamp = Date.now();
const TEACHER = { name: 'E2E Teacher', email: `e2e.${stamp}@lekhak.test`, password: `e2e-pass-${stamp}` };

test('teacher sets up an exam, a student writes and submits, the review verifies', async ({ browser }) => {
  // ── Teacher ──
  const teacherContext = await browser.newContext();
  const teacher = await teacherContext.newPage();
  await teacher.goto('/teacher/sign-in');
  await teacher.getByRole('button', { name: 'New here? Create an account' }).click();
  await teacher.getByLabel('Your name').fill(TEACHER.name);
  await teacher.getByLabel('Email').fill(TEACHER.email);
  await teacher.getByLabel('Password').fill(TEACHER.password);
  await teacher.getByRole('button', { name: 'Create account' }).click();
  await expect(teacher).toHaveURL(/\/teacher$/);

  await teacher.goto('/teacher/students');
  await teacher.getByRole('button', { name: 'Add student' }).click();
  await teacher.getByLabel('Name', { exact: true }).fill('Aarti Desai');
  await teacher.getByLabel('Roll number').fill('12');
  await teacher.getByRole('button', { name: 'Save student' }).click();
  await expect(teacher.getByRole('cell', { name: 'Aarti Desai', exact: true })).toBeVisible();

  await teacher.goto('/teacher/papers/new');
  await teacher.getByLabel('Title', { exact: true }).fill('History unit test');
  await teacher.getByLabel('Question', { exact: true }).first().fill('Give two reasons for the decline of the Mughal Empire.');
  await teacher.getByRole('button', { name: 'Save paper' }).click();
  // Saving goes back to the list of papers, which says what was saved.
  await expect(teacher).toHaveURL(/\/teacher\/papers$/);
  await expect(teacher.getByRole('status').filter({ hasText: 'Saved “History unit test”' })).toBeVisible();

  await teacher.goto('/teacher/exams/new');
  // A rules preset is required, and the practice run is ticked unless the teacher unticks it.
  await expect(teacher.getByRole('checkbox', { name: /^Practice run/ })).toBeChecked();
  await teacher.getByLabel('Exam title').fill('E2E exam');
  await teacher.getByRole('button', { name: 'Create exam' }).click(); // no preset yet: refused
  await expect(teacher).toHaveURL(/\/teacher\/exams\/new$/);
  await teacher.getByLabel(/Rules preset/).selectOption('builtin:depwd-2018');
  await teacher.getByRole('checkbox', { name: /^Practice run/ }).uncheck();
  await teacher.getByRole('button', { name: 'Create exam' }).click();
  await expect(teacher).toHaveURL(/\/teacher\/exams\/[0-9a-f-]{36}$/);
  const examUrl = teacher.url();
  await teacher.getByRole('button', { name: 'Open exam' }).click();
  await expect(teacher.getByRole('button', { name: 'Close exam' })).toBeVisible();
  const joinCode = (await teacher.locator('.join-code').textContent())!.trim();
  expect(joinCode).toMatch(/^[A-Z0-9]{6}$/);

  // ── Student (another browser, its own cookies) ──
  const studentContext = await browser.newContext();
  const student = await studentContext.newPage();
  await quietSpeech(student);
  await student.goto('/join');
  const fields = student.locator('main input');
  await fields.nth(0).fill(joinCode);
  await fields.nth(1).fill('12');
  await student.getByRole('button', { name: 'Join exam' }).click();
  await expect(student).toHaveURL(/\/exam$/);
  // The paper stays hidden until the exam time starts (review fix): no reading before the clock runs.
  const title = student.locator('#question-title');
  await expect(title).toContainText('The questions appear when you press Start');
  await expect(student.getByRole('button', { name: /^Question 1,/ })).toBeDisabled();
  await student.getByRole('button', { name: 'Keyboard' }).click();
  await expect(title).not.toContainText('The questions appear');
  await expect(student.getByRole('button', { name: /^Question 1,/ })).toBeEnabled();
  const box = student.getByPlaceholder('Type a sentence, or /replace Akbar with Aurangzeb');

  await box.fill('The later Mughal rulers were weak.');
  await box.press('Enter');
  await expect(student.locator('.sentence', { hasText: 'The later Mughal rulers were weak.' })).toBeVisible();
  await box.fill('High taxes made the farmers poor.');
  await box.press('Enter');
  await box.fill('/replace weak with feeble');
  await box.press('Enter');
  await expect(student.locator('.sentence', { hasText: 'The later Mughal rulers were feeble.' })).toBeVisible();
  await expect(student.locator('.pill', { hasText: 'Saved to server' })).toBeVisible();

  // The browser keeps only an encrypted copy (TASKS 8.3).
  const stored = await student.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const open = indexedDB.open('keyval-store');
        open.onsuccess = () => {
          const all = open.result.transaction('keyval').objectStore('keyval').getAll();
          all.onsuccess = () => resolve(JSON.stringify(all.result));
        };
      }),
  );
  expect(stored).toContain('"version":3');
  expect(stored).not.toContain('Mughal');

  await box.fill('/submit');
  await box.press('Enter');
  await expect(student.getByText(/Submit now\?/)).toBeVisible();
  await box.fill('/yes');
  await box.press('Enter');
  await expect(student.getByText('Submitted. Your teacher has your answers.')).toBeVisible();

  // Survey S10: after submitting, a comment and a rating with one key press; the signed answers don't change.
  await student.getByLabel(/Anything that went wrong/).fill('The fan was too loud for the microphone.');
  await student.getByRole('button', { name: '4 out of 5' }).focus();
  await student.keyboard.press('4');
  await expect(student.getByText('Thank you. You gave 4 out of 5. Your teacher will see this.')).toBeVisible();

  // ── Teacher reviews ──
  await teacher.goto(examUrl);
  await expect(teacher.getByText('Submitted', { exact: true }).first()).toBeVisible();
  await teacher.getByRole('link', { name: 'Aarti Desai' }).click();
  await expect(teacher).toHaveURL(/\/teacher\/sessions\//);
  await expect(teacher.getByText(/Verified\./)).toBeVisible();
  await expect(teacher.getByText('Rated 4 out of 5')).toBeVisible(); // S10
  await expect(teacher.getByText('The fan was too loud for the microphone.')).toBeVisible();
  await expect(teacher.locator('.sentence', { hasText: 'The later Mughal rulers were feeble.' }).first()).toBeVisible();

  // Security headers reach the browser (TASKS 8.5).
  const response = await teacher.request.get('/api/health');
  expect(response.headers()['content-security-policy']).toContain("frame-ancestors 'none'");

  await studentContext.close();
  await teacherContext.close();
});

test('a change without the CSRF token is refused for a signed-in teacher', async ({ page }) => {
  await page.goto('/teacher/sign-in');
  await page.getByRole('button', { name: 'New here? Create an account' }).click();
  await page.getByLabel('Your name').fill('CSRF Check');
  await page.getByLabel('Email').fill(`csrf.${stamp}@lekhak.test`);
  await page.getByLabel('Password').fill(TEACHER.password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/teacher$/);
  const status = await page.evaluate(async () => {
    const r = await fetch('/api/teacher/students', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Forged', rollNumber: '99', language: 'en-IN' }),
    });
    return r.status;
  });
  expect(status).toBe(403);
});
