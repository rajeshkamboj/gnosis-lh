import { test, expect, type Page } from 'playwright/test';
import { createClient } from '@supabase/supabase-js';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';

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
