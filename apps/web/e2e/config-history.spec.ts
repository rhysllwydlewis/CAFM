import { expect, test, type Page } from '@playwright/test';

// P2A-07d: configuration history, export and import (admin-16-config-history).

async function signInAs(page: Page, persona: string) {
  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByLabel('Email or username').fill(`${persona}@demo.example`);
  await page.getByLabel('Password', { exact: true }).fill('FmsDemo!2026');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

test('a Super User sees the history and can export, then check the exported file without changes', async ({ page }) => {
  await signInAs(page, 'superuser');
  await page.goto('/app/admin/config-history');
  await expect(page).toHaveTitle(/Configuration history/);
  await expect(page.getByRole('heading', { name: 'Changes' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Kind of setting' })).toBeVisible();

  const link = page.getByRole('link', { name: 'Download configuration' });
  await expect(link).toHaveAttribute('href', '/api/config/export');
  // Fetch the file the link points to with the signed-in session, then check it as an import.
  const exported = await page.request.get('/api/config/export');
  expect(exported.ok()).toBe(true);
  await page.locator('input[type=file]').setInputFiles({
    name: 'fmstead-configuration.json',
    mimeType: 'application/json',
    buffer: await exported.body(),
  });
  await expect(page.getByText('Nothing is saved until you import.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nothing to import' })).toBeDisabled();
});

test('a file that is not an export is refused', async ({ page }) => {
  await signInAs(page, 'superuser');
  await page.goto('/app/admin/config-history');
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('nope') });
  await expect(page.getByText('That file is not a configuration export.')).toBeVisible();
});

test('a requester cannot open configuration history', async ({ page }) => {
  await signInAs(page, 'requester');
  await page.goto('/app/admin/config-history');
  await expect(page).toHaveURL(/\/app$/);
});
