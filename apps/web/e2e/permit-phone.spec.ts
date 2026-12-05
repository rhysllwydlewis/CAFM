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

test.describe('permits on the phone', () => {
  test('a compliance officer sees permits, opens one and finds its steps', async ({ page }) => {
    await signInAs(page, 'compliance');
    await page.goto('/m/permits');
    await expect(page.getByRole('heading', { level: 1, name: 'Permits to work' })).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: 'App sections' }).getByRole('link', { name: 'Permits' }),
    ).toBeVisible();
    await page.getByRole('main').getByRole('link').first().click();
    await expect(page.getByText('Controls that must be in place')).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(results.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([]);
  });

  test('a technician has no Permits tab and is sent back to jobs', async ({ page }) => {
    await signInAs(page, 'technician');
    await page.goto('/m');
    await expect(
      page.getByRole('navigation', { name: 'App sections' }).getByRole('link', { name: 'Permits' }),
    ).toHaveCount(0);
    await page.goto('/m/permits');
    await expect(page).toHaveURL(/\/m$/);
  });
});
