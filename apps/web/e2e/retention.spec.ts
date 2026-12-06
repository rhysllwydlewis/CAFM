import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// P2A-08d: data retention, legal holds and subject access requests (admin-18-retention).

async function signInAs(page: Page, persona: string) {
  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByLabel('Email or username').fill(`${persona}@demo.example`);
  await page.getByLabel('Password', { exact: true }).fill('FmsDemo!2026');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

test('a Super User sees the periods, and a period below the minimum is refused', async ({ page }) => {
  await signInAs(page, 'superuser');
  await page.goto('/app/admin/retention');
  await expect(page).toHaveTitle(/Data and retention/);
  await expect(page.getByRole('heading', { name: 'Retention periods' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Legal holds' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Subject access requests' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Data and retention' })).toHaveAttribute('aria-current', 'page');

  await page.getByRole('button', { name: 'Change period for Notifications' }).click();
  await page.getByLabel('Notifications: kept for (days)').fill('5');
  await page.getByRole('button', { name: 'Save period' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'at least 30 days' })).toBeVisible();

  // Saving the standard period again leaves the demo as it was.
  await page.getByLabel('Notifications: kept for (days)').fill('180');
  await page.getByRole('button', { name: 'Save period' }).click();
  await expect(page.getByText('Retention period saved.')).toBeVisible();
});

test('a hold on a record that does not exist is refused', async ({ page }) => {
  await signInAs(page, 'superuser');
  await page.goto('/app/admin/retention');
  await page.getByLabel('Record id').fill('00000000-0000-4000-8000-000000000000');
  await page.getByLabel('Reason').first().fill('Checking the form');
  // Submit from the keyboard: on the phone layout Playwright's click lands on the wrong section after typing.
  await page.getByLabel('Reason').first().press('Enter');
  await expect(page.getByText('That record was not found.')).toBeVisible();
});

test('a Super User can find a person and an active person cannot be erased', async ({ page }) => {
  await signInAs(page, 'superuser');
  await page.goto('/app/admin/retention');
  await page.getByLabel('Name, email or username').fill('Tom Price');
  await page.getByLabel('Name, email or username').press('Enter');
  await expect(page.getByRole('button', { name: 'Download data about Tom Price' })).toBeVisible();
  await expect(page.getByText('Deactivate first to erase')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Erase data about Tom Price' })).toHaveCount(0);
});

test('a requester cannot open the page', async ({ page }) => {
  await signInAs(page, 'requester');
  await page.goto('/app/admin/retention');
  await expect(page).toHaveURL(/\/app$/);
});

test('the page has no accessibility violations', async ({ page }) => {
  await signInAs(page, 'superuser');
  await page.goto('/app/admin/retention');
  await expect(page.getByRole('heading', { name: 'Legal holds' })).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations).toEqual([]);
});
