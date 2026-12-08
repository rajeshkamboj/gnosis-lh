import { test, expect, type Page } from 'playwright/test';
import { createClient } from '@supabase/supabase-js';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';

function fixtures() {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL !== 'http://127.0.0.1:54321') {
    throw new Error('Use an isolated local Supabase stack.');
  }
  if (!process.env.SUPABASE_TEST_SERVICE_ROLE_KEY)
    throw new Error('Missing fixture administrator key.');
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_TEST_SERVICE_ROLE_KEY,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
}

function totp(secret: string) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (const char of secret) {
    if (char === '=') break;
    value = (value << 5) | alphabet.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >> bits) & 255);
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac('sha1', Buffer.from(bytes)).update(counter).digest();
  const offset = hash[hash.length - 1] & 15;
  return ((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0');
}

async function createUser(member: boolean) {
  const client = fixtures();
  const email = 'fixture-' + randomUUID() + '@example.com';
  const user = await client.auth.admin.createUser({ email, email_confirm: true });
  if (user.error) throw user.error;
  if (member) {
    const institute = await client
      .from('institutes')
      .insert({ name: 'Gnosis Learning Hub' })
      .select('id')
      .single();
    if (institute.error) throw institute.error;
    const profile = await client
      .from('profiles')
      .insert({ id: user.data.user.id, display_name: 'Demo administrator' });
    if (profile.error) throw profile.error;
    const membership = await client.from('institute_members').insert({
      institute_id: institute.data.id,
      profile_id: user.data.user.id,
      role: 'administrator',
    });
    if (membership.error) throw membership.error;
  }
  return email;
}

async function openLink(page: Page, email: string) {
  const link = await fixtures().auth.admin.generateLink({ type: 'magiclink', email });
  if (link.error) throw link.error;
  await page.goto(
    '/auth/confirm?type=email&token_hash=' + encodeURIComponent(link.data.properties.hashed_token),
  );
}

async function enroll(page: Page) {
  await expect(page).toHaveURL(/\/account\/security$/);
  await expect(page.getByRole('heading', { name: 'Authenticator verification' })).toBeVisible();
  await page.getByRole('button', { name: 'Set up authenticator' }).click();
  const secret = await page.locator('strong.font-mono').innerText();
  if (Date.now() % 30_000 > 27_000) await new Promise((resolve) => setTimeout(resolve, 3100));
  await page.getByLabel('Authenticator code').fill(totp(secret.trim()));
  await page.getByRole('button', { name: 'Verify code' }).click();
}

test('anonymous route is protected and invalid email has a visible label', async ({ page }) => {
  await page.goto('/students');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Email address').fill('invalid');
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.locator('#email-error')).toHaveText('Enter a valid email address.');
});

test('invalid confirmation redirects to sign-in without echoing a token', async ({ page }) => {
  await page.goto('/auth/confirm?type=recovery&token_hash=invalid');
  await expect(page).toHaveURL(/\/login\?link=invalid$/);
  await expect(page.getByText('This sign-in link is invalid or expired.')).toBeVisible();
});

test('public sign-in does not provision an unknown account', async ({ page }) => {
  const email = 'absent-' + randomUUID() + '@example.com';
  await page.goto('/login');
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByRole('status')).toContainText('If this address has access');
  const { data, error } = await fixtures().auth.admin.listUsers();
  expect(error).toBeNull();
  expect(data?.users.some((user) => user.email === email)).toBe(false);
});

test('invite-only workspace enforces MFA, adapts to mobile and signs out', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  const email = await createUser(true);
  await openLink(page, email);
  await enroll(page);
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Workspace', exact: true })).toBeVisible();
  await expect(
    page.locator('aside').getByText('Demo administrator', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Active students', exact: true })).toBeVisible();
  await expect(page.getByText('No revenue data available')).toBeVisible();
  const authCookies = (await page.context().cookies()).filter(({ name }) =>
    name.includes('auth-token'),
  );
  expect(authCookies.length).toBeGreaterThan(0);
  expect(authCookies.every(({ httpOnly }) => httpOnly)).toBe(true);
  await mkdir('test-results/screenshots', { recursive: true });
  await page.screenshot({ path: 'test-results/screenshots/dashboard-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('navigation', { name: 'Mobile workspace' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'test-results/screenshots/dashboard-mobile.png' });
  await page.locator('summary[aria-label="Change theme"]').click();
  await page.getByRole('button', { name: 'dark', exact: true }).click();
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  await page.locator('summary[aria-label="Account menu"]').click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login$/);
});

test('verified user without a membership stays unauthorized', async ({ page }) => {
  await openLink(page, await createUser(false));
  await enroll(page);
  await expect(page).toHaveURL(/\/unauthorized$/);
  await expect(page.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
});
test('administrator invitation establishes a session awaiting MFA', async ({ page }) => {
  const email = 'invite-' + randomUUID() + '@example.com';
  const invite = await fixtures().auth.admin.generateLink({ type: 'invite', email });
  if (invite.error) throw invite.error;
  await page.goto(
    '/auth/confirm?type=invite&token_hash=' +
      encodeURIComponent(invite.data.properties.hashed_token),
  );
  await expect(page).toHaveURL(/\/account\/security$/);
  await expect(page.getByRole('heading', { name: 'Authenticator verification' })).toBeVisible();
});

test('student registry creates a synthetic placement and preserves a rejoin gap', async ({
  page,
}) => {
  await openLink(page, await createUser(true));
  await enroll(page);
  await expect(page).toHaveURL(/\/dashboard$/);
  test.setTimeout(150_000);
  await page.goto('/batches/new');
  await page.getByLabel('Batch name').fill('Demo maths');
  await page.getByLabel('Subject').fill('Mathematics');
  await page.getByLabel('Grade').selectOption('6');
  await page.getByLabel('First active day').fill('2026-01-01');
  await page.getByLabel('Monthly fee').fill('1200.25');
  await page.getByRole('button', { name: 'Save batch' }).click();
  await expect(page.getByRole('heading', { name: 'Demo maths' })).toBeVisible();
  const batchUrl = page.url();

  await page.goto('/students/new');
  await page.getByLabel('Student ID').fill('SYNTHETIC-1');
  await page.getByLabel('Full name').fill('Demo student');
  await page.getByLabel('Father’s name').fill('Demo parent');
  await page.getByLabel('Date of birth').fill('2015-01-01');
  await page.getByLabel('Admission date').fill('2026-01-01');
  await page.getByLabel('School').fill('Demo school');
  await page.getByLabel('Grade').selectOption('6');
  await page.getByLabel('Primary WhatsApp number').fill('9000000000');
  await page.getByRole('button', { name: 'Save student' }).click();
  await expect(page.getByRole('heading', { name: 'Demo student' })).toBeVisible();
  const studentUrl = page.url();
  await page.getByRole('link', { name: 'Enrolments', exact: true }).click();
  const placement = async (date: string) => {
    await page.getByLabel('Destination batch').selectOption({ label: 'Demo maths' });
    await page.getByLabel('Joining date', { exact: true }).fill(date);
    await page.getByRole('button', { name: 'Review placement' }).click();
    await page.getByRole('button', { name: 'Confirm enrolment' }).click();
  };
  await placement('2026-01-01');
  await page.getByLabel('Last active day (included)').fill('2026-02-12');
  await page.getByLabel('Reason', { exact: true }).fill('Synthetic release');
  await page.getByRole('button', { name: 'Confirm release from this batch' }).click();
  await expect(page.getByRole('table').getByText('2026-02-12')).toBeVisible();
  await placement('2026-03-20');
  await expect(page.getByRole('table').getByText('2026-03-20')).toBeVisible();
  await page.goto(batchUrl + '?date=2026-02-13');
  await expect(
    page.getByText('No students are eligible for this batch on that date.'),
  ).toBeVisible();
  await page.goto(batchUrl + '?date=2026-03-20');
  await expect(page.getByRole('table').getByRole('link', { name: 'Demo student' })).toBeVisible();
  await mkdir('test-results/screenshots', { recursive: true });
  await page.screenshot({
    path: 'test-results/screenshots/phase-2-roster-desktop.png',
    fullPage: true,
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('link', { name: 'Demo student' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'test-results/screenshots/phase-2-roster-mobile.png' });

  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(studentUrl);
  await page.getByRole('link', { name: 'Fee ledger', exact: true }).click();
  await expect(page.getByText('Finance preview', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Invoice preview', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Calculate tuition for a billing cycle' }),
  ).toBeVisible();
  await page
    .getByRole('combobox', { name: 'Enrolment', exact: true })
    .selectOption({ label: 'Demo maths · 2026-03-20' });
  await page.getByLabel('Date in cycle').fill('2026-03-20');
  await page.getByRole('button', { name: 'Preview invoice' }).click();
  await expect(page.getByText(/Tuition subtotal/)).toContainText('464.61');
  await expect(page.getByRole('button', { name: 'Issue invoice' })).toHaveCount(0);
  await page.screenshot({
    path: 'test-results/screenshots/phase-3-invoice-preview.png',
    fullPage: true,
  });

  const nowInInstitute = new Date(Date.now() + (5 * 60 + 30) * 60_000);
  const day = nowInInstitute.toISOString().slice(0, 10);
  const weekday = ((nowInInstitute.getUTCDay() + 6) % 7) + 1;
  const batch = new URL(batchUrl).pathname.split('/').at(-1)!;
  await page.goto(batchUrl + '?view=timetable');
  await page.getByLabel('Weekday').selectOption(String(weekday));
  await page.getByLabel('Effective from').fill(day);
  await page.getByLabel('Local start time').fill('16:00');
  await page.getByLabel('Local end time').fill('17:00');
  await page.getByRole('button', { name: 'Save timetable period' }).click();
  await expect(page.getByRole('table').getByText('16:00')).toBeVisible();

  const registerUrl = '/attendance?batch=' + batch + '&day=' + day;
  const otherTab = await page.context().newPage();
  await Promise.all([page.goto(registerUrl), otherTab.goto(registerUrl)]);
  await page.getByRole('button', { name: 'Absent for Demo student' }).click();
  await otherTab.getByRole('button', { name: 'Present for Demo student' }).click();
  await Promise.all([
    page.getByRole('button', { name: 'Save register' }).click(),
    otherTab.getByRole('button', { name: 'Save register' }).click(),
  ]);
  await expect
    .poll(async () => {
      const [a, b] = await Promise.all([
        page.getByRole('alert').allTextContents(),
        otherTab.getByRole('alert').allTextContents(),
      ]);
      return [...a, ...b].filter((text) => text.includes('register or eligible roster changed'))
        .length;
    })
    .toBe(1);
  await otherTab.close();

  await page.goto(registerUrl);
  await expect(page.getByText('Saved · revision 1')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(page.getByRole('button', { name: 'Save register' })).toBeInViewport();
  await page.screenshot({ path: 'test-results/screenshots/phase-4-register-mobile.png' });
  await page.setViewportSize({ width: 1440, height: 960 });

  await page.goto('/calendar/holidays?batch=' + batch + '&day=' + day);
  await expect(page.getByText('Registers that will be cancelled')).toBeVisible();
  await page.getByLabel('Holiday name').fill('Synthetic holiday');
  await page.getByLabel('Reason').fill('Synthetic holiday conflict');
  await page.getByLabel('Cancel the listed registers and keep their audit history').check();
  await page.getByRole('button', { name: 'Publish holiday' }).click();
  await expect(page.getByText(/Synthetic holiday is published/)).toBeVisible();
  await page.goto(registerUrl);
  await expect(page.getByRole('heading', { name: 'Holiday · Synthetic holiday' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save register' })).toHaveCount(0);
  await page.goto(
    '/calendar?view=month&month=' + day.slice(0, 7) + '&batch=' + batch + '&day=' + day,
  );
  await expect(page.getByText('Synthetic holiday', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/screenshots/phase-4-calendar.png', fullPage: true });

  await test.step('Freeze, publish and correct an exam, then verify the individual report', async () => {
    await page.goto('/exams/new?batch=' + batch);
    await page.getByLabel('Exam name').fill('Synthetic algebra test');
    await page.getByLabel('Subject').fill('Mathematics');
    await page.getByLabel('Exam date').fill('2026-03-20');
    await page.getByRole('button', { name: 'Continue to participant selection' }).click();
    await expect(page.getByText('1 of 1 selected')).toBeVisible();
    await page.screenshot({
      path: 'test-results/screenshots/phase-5-selection-desktop.png',
      fullPage: true,
    });
    await page.getByRole('button', { name: 'Freeze participant roster' }).click();
    await page.getByRole('link', { name: 'Enter result' }).click();
    await page.getByLabel('Marks out of 50').fill('40.50');
    await page.getByRole('button', { name: 'Save result' }).click();
    await page.getByRole('button', { name: 'Publish results' }).click();
    await expect(page.getByText('Publication v1')).toBeVisible();
    await page.getByRole('link', { name: 'Correct result' }).click();
    await page.getByLabel('Marks out of 50').fill('45');
    await page.getByLabel('Correction reason').fill('Synthetic moderation');
    await page.getByRole('button', { name: 'Publish correction' }).click();
    await expect(page.getByText(/Publication v2/)).toBeVisible();
    await page.getByRole('link', { name: 'Version 1', exact: true }).click();
    await expect(page.getByText(/Publication v1.*Superseded/)).toBeVisible();
    await page.getByRole('link', { name: 'Report v1' }).click();
    await expect(
      page.getByText('40.5 / 50 · 81.00%', { exact: true }).filter({ visible: true }),
    ).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(studentUrl + '/progress?from=2026-03-01&to=2026-03-31');
    await expect(page.getByRole('heading', { name: 'Student progress report' })).toBeVisible();
    await expect(
      page.getByText('45 / 50 · 90.00%', { exact: true }).filter({ visible: true }),
    ).toBeVisible();
    await expect(page.getByText('Rank', { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await page.screenshot({
      path: 'test-results/screenshots/phase-5-progress-mobile.png',
      fullPage: true,
    });
    const file = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download PNG preview' }).click();
    expect((await file).suggestedFilename()).toBe('GnosisLH-progress.png');
  });
  await test.step('Review consent and download a manual WhatsApp notice', async () => {
    await page.setViewportSize({ width: 1440, height: 960 });
    const student = new URL(studentUrl).pathname.split('/').at(-1)!;
    await page.goto('/communications?student=' + student);
    await page.getByLabel('Notice title').fill('Synthetic timetable update');
    await page.getByLabel('Notice text').fill('Maths is at 4 PM tomorrow. <script> stays text.');
    await page.getByRole('button', { name: 'Review recipients' }).click();
    await expect(page.getByText('Consent unconfirmed for this number')).toBeVisible();
    await page.getByRole('link', { name: 'Review consent' }).click();
    await page.getByLabel(/Guardian decision for/).selectOption('allowed');
    await page.getByRole('checkbox', { name: /verified the guardian/ }).check();
    await page.getByRole('button', { name: 'Record decision' }).click();
    await expect(page.getByText('Guardian decision recorded.')).toBeVisible();
    await page.getByRole('link', { name: 'Compose for this student' }).click();
    await page.getByLabel('Notice title').fill('Synthetic timetable update');
    await page.getByLabel('Notice text').fill('Maths is at 4 PM tomorrow. <script> stays text.');
    await page.getByRole('button', { name: 'Review recipients' }).click();
    await expect(page.getByText('1 eligible · 0 skipped')).toBeVisible();
    await page.screenshot({
      path: 'test-results/screenshots/phase-6-recipient-review.png',
      fullPage: true,
    });
    await page.getByRole('button', { name: 'Prepare message' }).click();
    await page.getByRole('link', { name: 'Open prepared message' }).click();
    await page.getByRole('button', { name: 'Load recipient and card' }).click();
    await expect(page.locator('article')).toContainText('<script> stays text.');
    await page.getByRole('checkbox', { name: 'I checked the recipient and message.' }).check();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await page.screenshot({
      path: 'test-results/screenshots/phase-6-handoff-mobile.png',
      fullPage: true,
    });
    const attachment = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download PNG' }).click();
    expect((await attachment).suggestedFilename()).toBe('GnosisLH-notice.png');
    await page.getByRole('button', { name: 'Record manual handoff' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Handed off' })).toBeVisible();
    await page.goto('/notifications');
    const notice = page
      .getByRole('link', { name: 'Synthetic timetable update' })
      .locator('..')
      .locator('..');
    await notice.getByRole('button', { name: 'Mark as read' }).click();
    await expect(notice.getByText('Read', { exact: true })).toBeVisible();
  });
});

test('XLSX import previews synthetic identities and skips an existing code on a repeat', async ({
  page,
}) => {
  await openLink(page, await createUser(true));
  await enroll(page);
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto('/students/import');
  await expect(page.getByRole('heading', { name: 'Import students', exact: true })).toBeVisible();
  await page
    .getByLabel('Student CSV or XLSX file')
    .setInputFiles('tests/e2e/fixtures/students.xlsx');
  await page.getByRole('button', { name: 'Preview import' }).click();
  await expect(page.getByText('SYNTHETIC-XLSX · Synthetic imported student')).toBeVisible();
  await mkdir('test-results/screenshots', { recursive: true });
  await page.screenshot({
    path: 'test-results/screenshots/phase-2-import-preview.png',
    fullPage: true,
  });
  await page.getByRole('button', { name: 'Confirm selected import' }).click();
  await expect(page.getByRole('status')).toContainText('1 created, 0 updated');
  await page
    .getByLabel('Student CSV or XLSX file')
    .setInputFiles('tests/e2e/fixtures/students.xlsx');
  await page.getByRole('button', { name: 'Preview import' }).click();
  await expect(page.getByLabel('Update this record')).toBeVisible();
  await page.getByRole('button', { name: 'Confirm selected import' }).click();
  await expect(
    page.getByText('There are no selected changes to save.', { exact: true }),
  ).toBeVisible();
});

test('expenses appear in finance and export the filtered report', async ({ page }) => {
  await openLink(page, await createUser(true));
  await enroll(page);
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  await page.goto('/reports/expenses');
  const day = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  await page.getByLabel('Category', { exact: true }).fill('Supplies');
  await page.getByLabel('Description', { exact: true }).fill('=Synthetic stationery');
  await page.getByLabel('Amount in INR').fill('525.50');
  await page.getByLabel('Incurred date').fill(day);
  await page.getByLabel('Payment date (optional)').fill(day);
  await page.getByLabel('Payment method').selectOption('bank');
  await page.getByRole('button', { name: 'Record expense', exact: true }).click();
  await expect(page.getByRole('heading', { name: '=Synthetic stationery' })).toBeVisible();
  await page.goto('/reports/finance?basis=expense_cash&method=bank&category=Supplies');
  await expect(page.getByRole('heading', { name: 'Paid expenses', exact: true })).toBeVisible();
  await mkdir('test-results/screenshots', { recursive: true });
  await page.screenshot({
    path: 'test-results/screenshots/phase-7-finance-desktop.png',
    fullPage: true,
  });
  const csvFile = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download CSV' }).click();
  const csv = await readFile(await (await csvFile).path(), 'utf8');
  expect(csv).toContain("'=Synthetic stationery");
  expect(csv).toContain('525.5');
  const excelFile = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download Excel' }).click();
  expect((await excelFile).suggestedFilename()).toMatch(/\.xlsx$/);
  await page.getByRole('link', { name: 'Print or save PDF' }).click();
  await expect(page.locator('.financial-print table')).toContainText('525.50');
  const pdf = await page.pdf({ preferCSSPageSize: true });
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/reports/finance?basis=reconciliation');
  await expect(page.getByRole('heading', { name: 'Reconciliation', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({
    path: 'test-results/screenshots/phase-7-reconciliation-mobile.png',
    fullPage: true,
  });
});
