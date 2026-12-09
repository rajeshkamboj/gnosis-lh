import { test, expect } from 'playwright/test';

test('the offline fallback installs its public shell and preserves the cache boundary', async ({
  page,
}) => {
  await page.goto('/login');
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  const manifest = await page.request.get('/manifest.webmanifest');
  expect(await manifest.json()).toMatchObject({
    name: 'GnosisLH',
    display: 'standalone',
    icons: expect.arrayContaining([
      expect.objectContaining({ sizes: '192x192' }),
      expect.objectContaining({ sizes: '512x512', purpose: 'maskable' }),
    ]),
  });
  const icons = await page.request.get('/icons/gnosis-maskable-512.png');
  expect(icons.headers()['content-type']).toContain('image/png');
  const worker = await page.request.get('/sw.js');
  expect(worker.headers()['cache-control']).toContain('no-cache');
  const origin = new URL(page.url()).origin;
  const sameOrigin = await page.request.post('/api/attendance/offline', {
    headers: { Origin: origin },
    data: {},
    maxRedirects: 0,
  });
  expect(sameOrigin.status()).toBe(307);
  expect(sameOrigin.headers().location).toContain('/login');
  const crossOrigin = await page.request.post('/api/attendance/offline', {
    headers: { Origin: 'https://example.test' },
    data: {},
    maxRedirects: 0,
  });
  expect(crossOrigin.status()).toBe(403);
  await page.context().setOffline(true);
  await page.goto('/fees/receipts/example');
  await expect(page.getByRole('heading', { name: 'You’re offline' })).toBeVisible();
  await page.getByRole('link', { name: 'Open offline attendance' }).click();
  await expect(
    page.getByText('Download a register from workspace attendance', { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Queue attendance' })).toHaveCount(0);
  await page.getByText('Install GnosisLH', { exact: true }).click();
  await expect(page.getByText('iPhone or iPad.', { exact: false })).toBeVisible();
});
