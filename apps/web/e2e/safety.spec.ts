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

  test('a hot works permit shows its fire watch and can be printed', async ({ page }) => {
    await signInAs(page, 'compliance');
    await page.goto('/app/safety');
    const row = page.getByRole('table', { name: 'Permits to work' }).getByRole('row').filter({ hasText: 'Hot works' });
    await row.first().getByRole('link').first().click();
    await expect(page.getByRole('heading', { name: 'Fire watch' })).toBeVisible();
    await expect(page.getByText('60 minutes after the work is complete.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Print permit' })).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    await expect(page.getByRole('button', { name: 'Print permit' })).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Scope and controls' })).toBeVisible();
    await page.emulateMedia({ media: 'screen' });
    await assertAccessible(page);
  });

  test('a compliance officer writes a RAMS, edits the draft and submits it', async ({ page }) => {
    await signInAs(page, 'compliance');
    await page.goto('/app/safety?view=rams');
    await page.getByRole('link', { name: 'Write a RAMS' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Write a RAMS' })).toBeVisible();
    await assertAccessible(page);

    const title = `Roof gutter clearing ${Date.now()}`;
    await page.getByLabel('Title').fill(title);
    await page.getByLabel('The activity').fill('Clearing gutters from a mobile tower.');
    await page.getByLabel('Hazard 1', { exact: true }).fill('Fall from height');
    await page.getByLabel('Risk with controls 1').selectOption('medium');
    await page.getByLabel('Controls 1', { exact: true }).fill('Edge protection and a trained operative.');
    await page.getByRole('button', { name: 'Add a hazard' }).click();
    await page.getByLabel('Hazard 2', { exact: true }).fill('Falling debris');
    await page.getByLabel('Controls 2', { exact: true }).fill('Exclusion zone below.');
    await page.getByLabel('Step 1', { exact: true }).fill('Set up the tower');
    await page.getByRole('button', { name: 'Add a step' }).click();
    await page.getByLabel('Step 2', { exact: true }).fill('Clear the gutters');
    await page.getByLabel('Item 1', { exact: true }).fill('Gloves (EN 388, cut level C)');
    await page.getByRole('button', { name: 'Create RAMS' }).click();

    await expect(page.getByRole('heading', { level: 1, name: new RegExp(title) })).toBeVisible();
    await expect(page.getByText('Falling debris')).toBeVisible();

    await page.getByRole('link', { name: 'Edit draft' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Edit version 1' })).toBeVisible();
    await assertAccessible(page);
    await page.getByLabel('The activity').fill('Clearing gutters from a mobile tower, north elevation.');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText('Gloves (EN 388, cut level C)')).toBeVisible();
    await expect(page.getByText('north elevation')).toBeVisible();

    await page.getByRole('button', { name: 'Submit for review' }).click();
    await expect(page.getByText('To review').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Edit draft' })).toHaveCount(0);
  });

  test('a requester cannot reach the RAMS form', async ({ page }) => {
    await signInAs(page, 'requester');
    const response = await page.goto('/app/safety/rams/new');
    expect(response?.status()).toBe(404);
  });

  test('a technician cannot open the safety register', async ({ page }) => {
    await signInAs(page, 'technician');
    await page.goto('/app/safety');
    await expect(page.getByRole('table', { name: 'Permits to work' })).toHaveCount(0);
  });
});
