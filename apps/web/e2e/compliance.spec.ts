import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function signInAs(page: Page, persona: string) {
  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByLabel('Email or username').fill(persona + '@demo.example');
  await page.getByLabel('Password', { exact: true }).fill('FmsDemo!2026');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

async function assertAccessible(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations.map((violation) => [violation.id, violation.nodes.map((node) => node.target)])).toEqual([]);
}

test.describe('compliance screens', () => {
  test('the matrix, register, remedial actions and a requirement open for a compliance officer', async ({ page }) => {
    await signInAs(page, 'compliance');
    await page.goto('/app/compliance');
    await expect(page.getByRole('heading', { level: 1, name: 'Compliance' })).toBeVisible();
    await expect(page.getByRole('table', { name: /Compliance status for each site/ })).toBeVisible();
    await assertAccessible(page);

    await page.getByRole('link', { name: 'Register' }).click();
    await expect(page.getByRole('table', { name: 'Compliance requirements' })).toBeVisible();
    await assertAccessible(page);

    await page.getByRole('table', { name: 'Compliance requirements' }).getByRole('link').first().click();
    await expect(page.getByRole('heading', { name: 'Certificates' })).toBeVisible();
    await assertAccessible(page);

    await page.goto('/app/compliance?view=remedials');
    await expect(page.getByRole('navigation', { name: 'Filter remedial actions' })).toBeVisible();
    await assertAccessible(page);
  });

  test('a compliance officer records a certificate with a defect and closes the action', async ({ page }) => {
    await signInAs(page, 'compliance');
    await page.goto('/app/compliance?view=register');
    await page.getByRole('table', { name: 'Compliance requirements' }).getByRole('link').first().click();
    const reference = 'E2E-' + Date.now();
    const form = page.getByRole('form', { name: 'Record a certificate' });
    await form.getByLabel('Reference').fill(reference);
    await form.getByLabel('Issued on').fill(new Date().toISOString().slice(0, 10));
    await form.getByLabel('Defect found (optional)').fill('Loose cover ' + reference);
    await form.getByRole('button', { name: 'Record certificate' }).click();
    await expect(page.getByRole('cell', { name: reference, exact: true })).toBeVisible();
    const action = page.getByRole('listitem', { name: 'Loose cover ' + reference });
    await action.locator('select[name=status]').selectOption('done');
    await action.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('row').filter({ hasText: 'Loose cover ' + reference })).toContainText('done');
    await assertAccessible(page);
  });

  test('a requester is kept out', async ({ page }) => {
    await signInAs(page, 'requester');
    await page.goto('/app/compliance');
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(page.getByText('Your role doesn’t include Compliance')).toBeVisible();
  });

  test('the matrix fits a phone without scrolling the page sideways', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await signInAs(page, 'compliance');
    await page.goto('/app/compliance');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
