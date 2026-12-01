import { randomUUID } from 'node:crypto';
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

test('lists the demo contracts with the dates to watch, accessibly', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/contracts');
  await expect(page.getByRole('heading', { level: 1, name: 'Contracts & SLAs' })).toBeVisible();
  const table = page.getByRole('region', { name: 'Contracts' });
  await expect(table.getByRole('link', { name: 'Total FM: Riverside Academy Trust' })).toBeVisible();
  await expect(table.getByRole('link', { name: 'Lift maintenance and repair' })).toBeVisible();
  await expect(table.getByText('Draft').first()).toBeVisible();
  await expect(page.getByRole('list', { name: 'Dates to watch' })).toBeVisible();
  await assertAccessible(page);

  await page.getByLabel('Kind').selectOption('supplier');
  await page.getByRole('button', { name: 'Filter' }).click();
  await expect(page).toHaveURL(/kind=supplier/);
  const filtered = page.getByRole('region', { name: 'Contracts' });
  await expect(filtered.getByRole('link', { name: 'Total FM: Riverside Academy Trust' })).toHaveCount(0);
  await expect(filtered.getByRole('link', { name: 'Grounds maintenance' })).toBeVisible();
});

test('shows a contract with its service levels, places and dates', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/contracts');
  await page
    .getByRole('region', { name: 'Contracts' })
    .getByRole('link', { name: 'Total FM: Riverside Academy Trust' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: /Total FM: Riverside Academy Trust/ })).toBeVisible();
  const levels = page.getByRole('region', { name: 'Service levels' });
  await expect(levels.getByRole('row', { name: /P1 Emergency 15 min 1 h 4 h Round the clock/ })).toBeVisible();
  await expect(levels.getByRole('row', { name: /P3 Routine 4 h 3 days 10 days Opening hours/ })).toBeVisible();
  const places = page.getByRole('list', { name: 'Places covered' });
  await expect(places.getByText('Riverside Academy')).toBeVisible();
  await expect(places.getByText('St Fagans High School')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Escalation contacts' })).toBeVisible();
  await expect(
    page.getByRole('list', { name: 'Your dates' }).getByRole('listitem').filter({ hasText: 'Annual price review' }),
  ).toBeVisible();
  await assertAccessible(page);
});

test('adds a contract, sets its service levels and places and adds a date of its own', async ({ page }) => {
  const name = 'Cleaning ' + randomUUID().slice(0, 8);
  await signInAs(page, 'manager');
  await page.goto('/app/contracts/new');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Kind').selectOption('client');
  await page.getByLabel('Client', { exact: true }).fill('Bute Housing');
  await page.getByLabel('Status').selectOption('active');
  await page.getByLabel('Starts on').fill('2026-01-01');
  await page.getByLabel('Ends on').fill('2030-12-31');
  await page.getByLabel('Value a year').fill('120000');
  await page.getByRole('button', { name: 'Add a contact' }).click();
  await page.getByLabel('Name', { exact: true }).nth(1).fill('Duty manager');
  await assertAccessible(page);
  await page.getByRole('button', { name: 'Add contract' }).click();
  await expect(page.getByRole('heading', { level: 1, name: new RegExp(name) })).toBeVisible();
  await expect(page.getByText('£10,000')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Escalation contacts' }).getByText('Duty manager')).toBeVisible();

  await page.getByRole('link', { name: 'Edit service levels' }).click();
  await page.getByRole('group', { name: 'P2 Urgent' }).getByLabel('Set for this contract').check();
  await page.getByLabel('Respond within for P2 Urgent', { exact: true }).fill('30');
  await page.getByLabel('Unit for respond within for P2 Urgent').selectOption('min');
  await page.getByLabel('Attend within for P2 Urgent', { exact: true }).fill('2');
  await page.getByLabel('Fix within for P2 Urgent', { exact: true }).fill('1');
  await page.getByLabel('Unit for fix within for P2 Urgent').selectOption('d');
  await assertAccessible(page);
  await page.getByRole('button', { name: 'Save service levels' }).click();
  const levels = page.getByRole('region', { name: 'Service levels' });
  await expect(levels.getByRole('row', { name: /P2 Urgent 30 min 2 h 1 day Opening hours/ })).toBeVisible();

  await page.getByRole('link', { name: 'Edit places' }).click();
  await page
    .getByRole('group', { name: 'Places' })
    .getByLabel(/Bute Residential/)
    .check();
  await page.getByRole('button', { name: 'Save places' }).click();
  await expect(page.getByRole('list', { name: 'Places covered' }).getByText('Bute Residential')).toBeVisible();

  await page.getByLabel('What is it').fill('Price review');
  await page.getByLabel('Date', { exact: true }).fill('2027-03-01');
  await page.getByRole('button', { name: 'Add date' }).click();
  const own = page.getByRole('list', { name: 'Your dates' });
  await expect(own.getByRole('listitem').filter({ hasText: 'Price review' })).toBeVisible();
  await page.getByRole('button', { name: 'Done Price review' }).click();
  await expect(page.getByRole('button', { name: 'Not done Price review' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove Price review' }).click();
  await expect(page.getByText('No dates of your own yet.')).toBeVisible();

  // End it, so a contract made by the test does not keep setting the times of jobs at Bute Residential.
  await page.getByRole('link', { name: 'Edit contract' }).click();
  await page.getByLabel('Status').selectOption('terminated');
  await page.getByRole('button', { name: 'Save contract' }).click();
  await expect(page.getByRole('heading', { level: 1, name: new RegExp(name) })).toContainText('Terminated');
});

test('turns a bad form away with a reason and keeps what was typed', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/contracts/new');
  await page.getByLabel('Name', { exact: true }).fill('Backwards');
  await page.getByLabel('Client', { exact: true }).fill('Someone');
  await page.getByLabel('Starts on').fill('2027-01-01');
  await page.getByLabel('Ends on').fill('2026-01-01');
  await page.getByRole('button', { name: 'Add contract' }).click();
  await expect(page.locator('p[role="alert"]')).toContainText('The end date can’t be before the start date.');
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Backwards');
  await page.getByLabel('Ends on').fill('');
  await page.getByLabel('Value a year').fill('twelve');
  await page.getByRole('button', { name: 'Add contract' }).click();
  await expect(page.locator('p[role="alert"]')).toContainText('Enter the yearly value');
});

test('keeps contracts from people who cannot see them', async ({ page }) => {
  for (const persona of ['technician', 'requester']) {
    await signInAs(page, persona);
    const response = await page.goto('/app/contracts/new');
    expect(response?.status()).toBe(404);
  }
  // Finance can read contracts but not add them.
  await signInAs(page, 'finance');
  await page.goto('/app/contracts');
  await expect(page.getByRole('heading', { level: 1, name: 'Contracts & SLAs' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Add a contract' })).toHaveCount(0);
  expect((await page.goto('/app/contracts/new'))?.status()).toBe(404);
});

test('shows the priority names an organisation has chosen, in contracts and in work orders', async ({ page }) => {
  // It changes a setting for the whole organisation, so it runs once: the desktop and phone runs share one database.
  test.skip(test.info().project.name !== 'desktop', 'Changes organisation-wide settings');
  await signInAs(page, 'admin');
  await page.goto('/app/admin/terminology');
  const box = page.getByLabel('Your name for P1 Emergency');
  try {
    await box.fill('Category A: 2 hour');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Terminology saved.')).toBeVisible();

    await page.goto('/app/contracts');
    await page
      .getByRole('region', { name: 'Contracts' })
      .getByRole('link', { name: 'Total FM: Riverside Academy Trust' })
      .click();
    const levels = page.getByRole('region', { name: 'Service levels' });
    await expect(levels.getByRole('cell', { name: 'Category A: 2 hour' })).toBeVisible();
    await expect(levels.getByRole('cell', { name: 'P2 Urgent' })).toBeVisible();
    await page.getByRole('link', { name: 'Edit service levels' }).click();
    await expect(page.getByLabel('Respond within for Category A: 2 hour', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Terminology' })).toBeVisible();

    await page.goto('/app/work-orders');
    await expect(page.getByLabel('Priority').first().locator('option', { hasText: 'Category A: 2 hour' })).toHaveCount(
      1,
    );
  } finally {
    await page.goto('/app/admin/terminology');
    await page.getByLabel('Your name for P1 Emergency').fill('');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Terminology saved.')).toBeVisible();
  }
  await page.goto('/app/work-orders');
  await expect(page.getByLabel('Priority').first().locator('option', { hasText: 'P1 Emergency' })).toHaveCount(1);
});
