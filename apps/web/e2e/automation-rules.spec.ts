import { expect, test, type Page } from '@playwright/test';

// P2A-06d: automation rules screen (admin-04-workflow).

// Press a button from the keyboard: it works the same on the phone layout, where the long form scrolls.
async function press(page: Page, name: string, exact = false) {
  const button = page.getByRole('button', { name, exact });
  await button.focus();
  await page.keyboard.press('Enter');
}

async function signInAs(page: Page, persona: string) {
  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByLabel('Email or username').fill(`${persona}@demo.example`);
  await page.getByLabel('Password', { exact: true }).fill('FmsDemo!2026');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

test('a Super User makes a rule, tests it, switches it on and deletes it', async ({ page }) => {
  await signInAs(page, 'superuser');
  await page.goto('/app/admin/automation');
  await expect(page).toHaveTitle(/Automation rules/);

  await page.getByRole('button', { name: 'New rule' }).click();
  const name = `E2E rule ${Date.now()}`;
  await page.getByLabel('Name', { exact: true }).fill(name);
  await press(page, 'Add condition');
  await press(page, 'Save rule');
  await expect(page.getByText('switched off.')).toBeVisible();

  await page.getByLabel('Test run: a sample record, as JSON (nothing is changed or sent)').fill('{"priority": 1}');
  await press(page, 'Test run', true);
  await expect(page.getByText('The rule would run.')).toBeVisible();

  await page.getByLabel('Switched on').focus();
  await page.keyboard.press('Space');
  await press(page, 'Save rule');
  await expect(page.getByText('and switched on.')).toBeVisible();

  await press(page, 'Run history');
  await expect(page.getByRole('region', { name: 'Run history' })).toContainText('Test');

  await press(page, 'Delete rule');
  await expect(page.getByText('Rule deleted.')).toBeVisible();
});

test('a requester cannot open automation rules', async ({ page }) => {
  await signInAs(page, 'requester');
  await page.goto('/app/admin/automation');
  await expect(page).toHaveURL(/\/app$/);
});
