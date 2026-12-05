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

test('the site rules page lists sites, rules and inductions and is accessible', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/contractors/site-rules');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('heading', { name: 'Site rules and inductions', level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Sites' })).toContainText('Cardiff HQ');
  await expect(page.getByRole('heading', { name: 'Record an induction' })).toBeVisible();
  await assertAccessible(page);
});

test('staff set a site rule and take it away again', async ({ page, isMobile }) => {
  // The demo data is shared by the desktop and phone projects running side by side, so only desktop changes it.
  test.skip(isMobile, 'The desktop project changes the rule.');
  await signInAs(page, 'manager');
  await page.goto('/app/contractors/site-rules');
  await page.waitForLoadState('networkidle');
  const setRule = page.getByRole('link', { name: /^Set rule for / }).first();
  const site = ((await setRule.textContent()) ?? '').replace(/^Set rule for /, '').trim();
  await setRule.click();
  await expect(page.getByRole('heading', { name: `Rule for ${site}` })).toBeVisible();
  await page.getByLabel('Latitude').fill('51.5');
  await page.getByLabel('Longitude').fill('-3.2');
  await page.getByLabel('Fence radius (metres)').fill('120');
  await page.getByRole('button', { name: 'Save rule' }).click();
  await expect(page.getByRole('status')).toContainText('Rule saved.');
  await expect(page.getByRole('region', { name: 'Sites' }).getByText('120 m')).toBeVisible();
  await page.getByRole('button', { name: 'Remove rule' }).click();
  await expect(page.getByRole('region', { name: 'Sites' }).getByText('120 m')).toHaveCount(0);
});

test('a requester can’t open the site rules page', async ({ page }) => {
  await signInAs(page, 'requester');
  await page.goto('/app/contractors/site-rules');
  await expect(page.getByRole('heading', { name: 'Site rules and inductions' })).toHaveCount(0);
});
