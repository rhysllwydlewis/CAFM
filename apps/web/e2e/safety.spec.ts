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

test.describe('health and safety screens', () => {
  test('permits and RAMS list and open for a compliance officer', async ({ page }) => {
    await signInAs(page, 'compliance');
    await page.goto('/app/safety');
    await expect(page.getByRole('heading', { level: 1, name: 'Health & safety' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Permits to work' })).toBeVisible();
    await assertAccessible(page);

    await page.getByRole('table', { name: 'Permits to work' }).getByRole('link').first().click();
    await expect(page.getByRole('heading', { name: 'Scope and controls' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Isolations' })).toBeVisible();
    await assertAccessible(page);

    await page.goto('/app/safety?view=rams');
    await expect(page.getByRole('table', { name: 'Risk assessments and method statements' })).toBeVisible();
    await page.getByRole('table', { name: 'Risk assessments and method statements' }).getByRole('link').first().click();
    await expect(page.getByRole('heading', { name: /^Version \d/ }).first()).toBeVisible();
    await assertAccessible(page);
  });

  test('a technician cannot open the safety register', async ({ page }) => {
    await signInAs(page, 'technician');
    await page.goto('/app/safety');
    await expect(page.getByRole('table', { name: 'Permits to work' })).toHaveCount(0);
  });
});
