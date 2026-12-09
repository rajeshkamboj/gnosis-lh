import { test, expect, type Page } from 'playwright/test';
import { createClient } from '@supabase/supabase-js';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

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

async function capturePhase10(page: Page, screen: string) {
  await mkdir('test-results/screenshots', { recursive: true });
  for (const [width, height, device] of [
    [1440, 960, 'desktop'],
    [390, 844, 'mobile'],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const theme of ['light', 'dark']) {
      await page.locator('summary[aria-label="Change theme"]').click();
      await page.getByRole('button', { name: theme, exact: true }).click();
      await expect(page.locator('html')).toHaveClass(new RegExp('(^| )' + theme + '( |$)'));
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      await page.screenshot({
        path: 'test-results/screenshots/phase-10-' + screen + '-' + device + '-' + theme + '.png',
        fullPage: true,
      });
    }
  }
  await page.locator('summary[aria-label="Change theme"]').click();
  await page.getByRole('button', { name: 'light', exact: true }).click();
  await page.setViewportSize({ width: 1440, height: 960 });
}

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
  await expect(page.getByRole('heading', { name: 'Today at Gnosis' })).toBeVisible();
  for (const width of [320, 768, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  }
  const skipLink = page.getByRole('link', { name: 'Skip to content' });
  await skipLink.focus();
  await expect(skipLink).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.locator('#workspace-content')).toBeFocused();
  await capturePhase10(page, 'dashboard-sparse');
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
  await page.getByLabel('Batch name').filter({ visible: true }).fill('Demo maths');
  await page.getByLabel('Subject').filter({ visible: true }).fill('Mathematics');
  await page.getByLabel('Grade').filter({ visible: true }).selectOption('6');
  await page.getByLabel('First active day').filter({ visible: true }).fill('2026-01-01');
  await page.getByLabel('Monthly fee').filter({ visible: true }).fill('1200.25');
  await page.getByRole('button', { name: 'Save batch' }).click();
  await expect(page.getByRole('heading', { name: 'Demo maths' })).toBeVisible();
  const batchUrl = page.url();

  await page.goto('/students/new');
  await page.getByLabel('Student ID').filter({ visible: true }).fill('SYNTHETIC-1');
  await page.getByLabel('Full name').filter({ visible: true }).fill('Demo student');
  await page.getByLabel('Father’s name').filter({ visible: true }).fill('Demo parent');
  await page.getByLabel('Date of birth').filter({ visible: true }).fill('2015-01-01');
  await page.getByLabel('Admission date').filter({ visible: true }).fill('2026-01-01');
  await page.getByLabel('School').filter({ visible: true }).fill('Demo school');
  await page.getByLabel('Grade').filter({ visible: true }).selectOption('6');
  await page.getByLabel('Primary WhatsApp number').filter({ visible: true }).fill('9000000000');
  await page.getByRole('button', { name: 'Save student' }).click();
  await expect(page.getByRole('heading', { name: 'Demo student' })).toBeVisible();
  const studentUrl = page.url();
  await page.getByRole('link', { name: 'Enrolments', exact: true }).click();
  const placement = async (date: string) => {
    await page
      .getByLabel('Destination batch')
      .filter({ visible: true })
      .selectOption({ label: 'Demo maths' });
    await page.getByLabel('Joining date', { exact: true }).filter({ visible: true }).fill(date);
    await page.getByRole('button', { name: 'Review placement' }).click();
    await page.getByRole('button', { name: 'Confirm enrolment' }).click();
  };
  await placement('2026-01-01');
  await page.getByLabel('Last active day (included)').filter({ visible: true }).fill('2026-02-12');
  await page
    .getByLabel('Reason', { exact: true })
    .filter({ visible: true })
    .fill('Synthetic release');
  await page.getByRole('button', { name: 'Confirm release from this batch' }).click();
  await expect(
    page.getByRole('table').getByText('2026-02-12').filter({ visible: true }),
  ).toBeVisible();
  await placement('2026-03-20');
  await expect(
    page.getByRole('table').getByText('2026-03-20').filter({ visible: true }),
  ).toBeVisible();
  await page.goto(batchUrl + '?date=2026-02-13');
  await expect(
    page
      .getByText('No students are eligible for this batch on that date.')
      .filter({ visible: true }),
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
  await expect(
    page.getByText('Posting unavailable', { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await capturePhase10(page, 'fees-posting-unavailable');
  await page.getByRole('link', { name: 'Invoice preview', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Calculate tuition for a billing cycle' }),
  ).toBeVisible();
  await page
    .getByRole('combobox', { name: 'Enrolment', exact: true })
    .selectOption({ label: 'Demo maths · 2026-03-20' });
  await page.getByLabel('Date in cycle').filter({ visible: true }).fill('2026-03-20');
  await page.getByRole('button', { name: 'Preview invoice' }).click();
  await expect(
    page
      .locator('#workspace-content')
      .getByText(/Tuition subtotal/)
      .filter({ visible: true }),
  ).toContainText('464.61');
  await expect(page.getByRole('button', { name: 'Issue invoice' })).toHaveCount(0);
  await page.screenshot({
    path: 'test-results/screenshots/phase-3-invoice-preview.png',
    fullPage: true,
  });

  const student = new URL(studentUrl).pathname.split('/').at(-1)!;
  const fixture = fixtures();
  const selected = await fixture.from('students').select('institute_id').eq('id', student).single();
  if (selected.error) throw selected.error;
  const policy = await fixture.from('billing_policies').insert({
    institute_id: selected.data.institute_id,
    effective_on: '2026-01-01',
    approved_at: new Date().toISOString(),
    approval_reference: 'SYNTHETIC-ONLY',
    cycle_mode: 'calendar',
    auto_apply_credit: false,
  });
  if (policy.error) throw policy.error;
  await page.goto('/fees?view=collect&student=' + student);
  const amount = page.getByRole('textbox', { name: /^Amount/ }).filter({ visible: true });
  await expect(amount).toHaveCount(1);
  const confirmPayment = page.getByRole('button', { name: 'Confirm payment' });
  await amount.fill('125.25');
  await page.context().setOffline(true);
  await expect(confirmPayment).toBeDisabled();
  await expect(amount).toHaveValue('125.25');
  await page.context().setOffline(false);
  await page.route(/\/fees\?view=collect/, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const recorded = await route.fetch();
    expect(recorded.ok()).toBe(true);
    await route.abort('failed');
  });
  await confirmPayment.click();
  const retryPayment = page.getByRole('button', { name: 'Retry same transaction' });
  await expect(retryPayment).toBeVisible();
  await expect(amount).toBeDisabled();
  await expect(page.getByRole('link', { name: 'Open receipt' })).toHaveCount(0);
  await page.unroute(/\/fees\?view=collect/);
  await retryPayment.click();
  await expect(page.getByRole('link', { name: 'Open receipt' })).toBeVisible();
  const payment = await fixture.from('payments').select('amount_paise').eq('student_id', student);
  expect(payment.error).toBeNull();
  expect(payment.data).toEqual([{ amount_paise: 12525 }]);

  const nowInInstitute = new Date(Date.now() + (5 * 60 + 30) * 60_000);
  const day = nowInInstitute.toISOString().slice(0, 10);
  const weekday = ((nowInInstitute.getUTCDay() + 6) % 7) + 1;
  const batch = new URL(batchUrl).pathname.split('/').at(-1)!;
  await page.goto(batchUrl + '?view=timetable');
  await page.getByLabel('Weekday').filter({ visible: true }).selectOption(String(weekday));
  await page.getByLabel('Effective from').filter({ visible: true }).fill(day);
  await page.getByLabel('Local start time').filter({ visible: true }).fill('16:00');
  await page.getByLabel('Local end time').filter({ visible: true }).fill('17:00');
  await page.getByRole('button', { name: 'Save timetable period' }).click();
  await expect(page.getByRole('table').getByText('16:00').filter({ visible: true })).toBeVisible();

  await page.goto('/students');
  await expect(
    page.getByRole('link', { name: 'Demo student' }).filter({ visible: true }),
  ).toBeVisible();
  await capturePhase10(page, 'students');

  const registerUrl = '/attendance?batch=' + batch + '&day=' + day;
  const otherTab = await page.context().newPage();
  await Promise.all([page.goto('/dashboard'), otherTab.goto(registerUrl)]);
  await expect(page.getByText('Grade 6', { exact: true }).filter({ visible: true })).toBeVisible();
  await mkdir('test-results/phase-10', { recursive: true });
  const timing = await page.evaluate(() => {
    const navigation = performance.getEntriesByType('navigation')[0] as
      PerformanceNavigationTiming | undefined;
    return (
      navigation && {
        responseStartMs: Math.round(navigation.responseStart),
        domContentLoadedMs: Math.round(navigation.domContentLoadedEventEnd),
      }
    );
  });
  await writeFile('test-results/phase-10/dashboard-timing.json', JSON.stringify(timing, null, 2));
  await capturePhase10(page, 'dashboard-populated');
  await page.getByRole('link', { name: 'Open register for Demo maths' }).click();
  await capturePhase10(page, 'attendance');
  await expect(page).toHaveURL(new RegExp('/attendance\\?batch=' + batch + '&day=' + day + '$'));
  const absentMark = page.getByRole('button', { name: 'Absent for Demo student' });
  await absentMark.click();
  await expect(absentMark).toHaveAttribute('aria-pressed', 'true');
  await page.goBack();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole('link', { name: 'Open register for Demo maths' }).click();
  await expect(absentMark).toHaveAttribute('aria-pressed', 'true');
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
  if (await page.getByRole('button', { name: 'Reload current register' }).isVisible()) {
    await Promise.all([
      page.waitForEvent('dialog').then((dialog) => dialog.accept()),
      page.getByRole('button', { name: 'Reload current register' }).click(),
    ]);
    await expect(page.getByRole('button', { name: 'Reload current register' })).toHaveCount(0);
  }

  await page.goto(registerUrl);
  await expect(page.getByText('Saved · revision 1').filter({ visible: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(page.getByRole('button', { name: 'Save register' })).toBeInViewport();
  await page.screenshot({ path: 'test-results/screenshots/phase-4-register-mobile.png' });
  await page.setViewportSize({ width: 1440, height: 960 });

  await page.locator('summary').filter({ hasText: 'Offline attendance' }).click();
  await page
    .getByLabel('This is a private device', { exact: false })
    .filter({ visible: true })
    .check();
  await page.getByRole('button', { name: 'Download this register' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Register downloaded.' })).toBeVisible();
  const offline = '/offline/v1/attendance.html';
  await page.context().setOffline(true);
  await page.goto('/students?private=never-cache');
  await expect(page.getByRole('heading', { name: 'You’re offline' })).toBeVisible();
  await page.getByRole('link', { name: 'Open offline attendance' }).click();
  await page.getByLabel('Demo student').filter({ visible: true }).selectOption('leave');
  await page
    .getByLabel('Reason for editing')
    .filter({ visible: true })
    .fill('Synthetic offline change');
  await page.getByRole('button', { name: 'Queue attendance' }).click();
  await expect(page.getByText('1 pending draft(s).').filter({ visible: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('1 pending draft(s).').filter({ visible: true })).toBeVisible();
  const cachedPaths = await page.evaluate(async () =>
    (await (await caches.open('gnosis-shell-1')).keys()).map(
      (request) => new URL(request.url).pathname,
    ),
  );
  expect(cachedPaths).toContain(offline);
  expect(
    cachedPaths.every((path) => /^\/(offline\/v1\/|icons\/|icon\.svg$|_next\/static\/)/.test(path)),
  ).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'test-results/screenshots/phase-8-offline-mobile.png' });
  await page.setViewportSize({ width: 1440, height: 960 });

  let originalDraft: unknown;
  await page.route('**/api/attendance/offline', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    originalDraft = route.request().postDataJSON();
    const result = await route.fetch();
    expect(result.status(), await result.text()).toBe(200);
    await route.abort('failed');
  });
  await page.context().setOffline(false);
  await expect(
    page.getByText('Sync could not be confirmed', { exact: false }).filter({ visible: true }),
  ).toBeVisible();
  await page.unroute('**/api/attendance/offline');
  await page.route('**/api/attendance/offline', async (route) => {
    if (route.request().method() === 'POST')
      expect(route.request().postDataJSON()).toEqual(originalDraft);
    await route.continue();
  });
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(page.getByText('1 pending draft(s).')).toHaveCount(0);
  await page.unroute('**/api/attendance/offline');
  await page.goto(registerUrl);
  await expect(page.getByText('Saved · revision 2').filter({ visible: true })).toBeVisible();
  await page.locator('summary').filter({ hasText: 'Offline attendance' }).click();
  await page.getByRole('button', { name: 'Download this register' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Register downloaded.' })).toBeVisible();

  const offlineTab = await page.context().newPage();
  await offlineTab.goto(offline);
  await expect(offlineTab.getByLabel('Demo student')).toBeVisible();
  await page.context().setOffline(true);
  await offlineTab.getByLabel('Demo student').filter({ visible: true }).selectOption('present');
  await offlineTab
    .getByLabel('Reason for editing')
    .filter({ visible: true })
    .fill('Synthetic holiday conflict draft');
  await offlineTab.getByRole('button', { name: 'Queue attendance' }).click();
  await expect(offlineTab.getByText('1 pending draft(s).').filter({ visible: true })).toBeVisible();
  await offlineTab.close();
  // Pause all POSTs until the holiday is published to reproduce a stale draft.
  await page.route('**/api/attendance/offline', async (route) => {
    if (route.request().method() === 'POST') await route.abort();
    else await route.continue();
  });
  await page.context().setOffline(false);
  await page.goto('/calendar/holidays?batch=' + batch + '&day=' + day);
  await expect(
    page.getByText('Registers that will be cancelled').filter({ visible: true }),
  ).toBeVisible();
  await page.getByLabel('Holiday name').filter({ visible: true }).fill('Synthetic holiday');
  await page.getByLabel('Reason').filter({ visible: true }).fill('Synthetic holiday conflict');
  await page
    .getByLabel('Cancel the listed registers and keep their audit history')
    .filter({ visible: true })
    .check();
  await page.getByRole('button', { name: 'Publish holiday' }).click();
  await expect(
    page.getByText(/Synthetic holiday is published/).filter({ visible: true }),
  ).toBeVisible();
  await page.unroute('**/api/attendance/offline');
  await page.goto(offline);
  await expect(
    page.getByText('A holiday prevents saving attendance').filter({ visible: true }),
  ).toBeVisible();
  await page.getByText('Review proposed marks').click();
  await expect(
    page.getByText('Demo student · Leave → Present').filter({ visible: true }),
  ).toBeVisible();
  const scope = await page.request.get('/api/attendance/offline');
  expect(scope.headers()['cache-control']).toContain('no-store');
  await page.screenshot({ path: 'test-results/screenshots/phase-8-conflict-desktop.png' });
  await page.goto(registerUrl);
  await expect(page.getByRole('heading', { name: 'Holiday · Synthetic holiday' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save register' })).toHaveCount(0);
  await page.goto(
    '/calendar?view=month&month=' + day.slice(0, 7) + '&batch=' + batch + '&day=' + day,
  );
  await expect(
    page.getByText('Synthetic holiday', { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await page.screenshot({ path: 'test-results/screenshots/phase-4-calendar.png', fullPage: true });

  await test.step('Freeze, publish and correct an exam, then verify the individual report', async () => {
    await page.goto('/exams/new?batch=' + batch);
    await page.getByLabel('Exam name').filter({ visible: true }).fill('Synthetic algebra test');
    await page.getByLabel('Subject').filter({ visible: true }).fill('Mathematics');
    await page.getByLabel('Exam date').filter({ visible: true }).fill('2026-03-20');
    await page.getByRole('button', { name: 'Continue to participant selection' }).click();
    await expect(page.getByText('1 of 1 selected').filter({ visible: true })).toBeVisible();
    await page.screenshot({
      path: 'test-results/screenshots/phase-5-selection-desktop.png',
      fullPage: true,
    });
    await page.getByRole('button', { name: 'Freeze participant roster' }).click();
    await page.getByRole('link', { name: 'Enter result' }).click();
    await page.getByLabel('Marks out of 50').filter({ visible: true }).fill('40.50');
    await page.getByRole('button', { name: 'Save result' }).click();
    await page.getByRole('button', { name: 'Publish results' }).click();
    await expect(page.getByText('Publication v1').filter({ visible: true })).toBeVisible();
    await page.getByRole('link', { name: 'Correct result' }).click();
    await page.getByLabel('Marks out of 50').filter({ visible: true }).fill('45');
    await page
      .getByLabel('Correction reason')
      .filter({ visible: true })
      .fill('Synthetic moderation');
    await page.getByRole('button', { name: 'Publish correction' }).click();
    await expect(page.getByText(/Publication v2/).filter({ visible: true })).toBeVisible();
    await page.getByRole('link', { name: 'Version 1', exact: true }).click();
    await expect(
      page.getByText(/Publication v1.*Superseded/).filter({ visible: true }),
    ).toBeVisible();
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
    await page
      .getByLabel('Notice title')
      .filter({ visible: true })
      .fill('Synthetic timetable update');
    await page
      .getByLabel('Notice text')
      .filter({ visible: true })
      .fill('Maths is at 4 PM tomorrow. <script> stays text.');
    await page.getByRole('textbox', { name: 'Find students by name' }).fill('Demo');
    await page.getByRole('button', { name: 'Find students' }).click();
    await expect(page).toHaveURL(/[?&]q=Demo(?:&|$)/);
    await expect(page.getByRole('textbox', { name: 'Notice title' })).toHaveValue(
      'Synthetic timetable update',
    );
    await page.getByRole('button', { name: 'Review recipients' }).click();
    await expect(
      page.getByText('Consent unconfirmed for this number').filter({ visible: true }),
    ).toBeVisible();
    await capturePhase10(page, 'communication-consent-review');
    await page.getByRole('link', { name: 'Review consent' }).click();
    await page
      .getByLabel(/Guardian decision for/)
      .filter({ visible: true })
      .selectOption('allowed');
    await page.getByRole('checkbox', { name: /verified the guardian/ }).check();
    await page.getByRole('button', { name: 'Record decision' }).click();
    await expect(
      page.getByText('Guardian decision recorded.').filter({ visible: true }),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Compose for this student' }).click();
    await page
      .getByLabel('Notice title')
      .filter({ visible: true })
      .fill('Synthetic timetable update');
    await page
      .getByLabel('Notice text')
      .filter({ visible: true })
      .fill('Maths is at 4 PM tomorrow. <script> stays text.');
    await page.getByRole('button', { name: 'Review recipients' }).click();
    await expect(page.getByText('1 eligible · 0 skipped').filter({ visible: true })).toBeVisible();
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
    await expect(notice.getByText('Read', { exact: true }).filter({ visible: true })).toBeVisible();
  });

  await page.locator('summary[aria-label="Account menu"]').click();
  const signOut = page.getByRole('button', { name: 'Sign out' });
  await Promise.all([
    page.waitForEvent('dialog').then((dialog) => dialog.dismiss()),
    signOut.click(),
  ]);
  await expect(page).toHaveURL(/\/notifications$/);
  await Promise.all([
    page.waitForEvent('dialog').then((dialog) => dialog.accept()),
    signOut.click(),
  ]);
  await expect(page).toHaveURL(/\/login$/);
  await page.context().setOffline(true);
  await page.goto(offline);
  await expect(
    page.getByText('Download a register from workspace attendance', { exact: false }),
  ).toBeVisible();
  await expect(page.getByText('Demo student', { exact: false })).toHaveCount(0);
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
  const exportHref = await page.getByRole('link', { name: 'Download CSV' }).getAttribute('href');
  expect(exportHref).toBeTruthy();
  const downloadPath = exportHref!;
  const tenantExport = await page.request.get(downloadPath);
  expect(tenantExport.headers()['cache-control']).toMatch(/private.*no-store/);
  expect(tenantExport.headers()['server-timing']).toMatch(/workspace_proxy;dur=\d+/);
  expect(tenantExport.headers()['content-disposition']).toMatch(/^attachment;/);

  const otherContext = await page
    .context()
    .browser()!
    .newContext({ baseURL: new URL(page.url()).origin });
  try {
    const anonymous = await otherContext.request.get(downloadPath, { maxRedirects: 0 });
    expect(anonymous.headers().location).toContain('/login');

    const otherPage = await otherContext.newPage();
    await openLink(otherPage, await createUser(true));
    await expect(otherPage).toHaveURL(/\/account\/security$/);
    const beforeMfa = await otherContext.request.get(downloadPath, { maxRedirects: 0 });
    expect(beforeMfa.headers().location).toContain('/account/security');

    await enroll(otherPage);
    await expect(otherPage).toHaveURL(/\/dashboard$/);
    const otherTenant = await otherContext.request.get(downloadPath);
    expect(otherTenant.ok()).toBe(true);
    expect(await otherTenant.text()).not.toContain('Synthetic stationery');
  } finally {
    await otherContext.close();
  }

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
