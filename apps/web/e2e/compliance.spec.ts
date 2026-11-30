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

  test('a compliance officer opens a certificate, keeps its scan and downloads it again', async ({ page }) => {
    await signInAs(page, 'compliance');
    await page.goto('/app/compliance?view=register');
    await page.getByRole('table', { name: 'Compliance requirements' }).getByRole('link').first().click();
    const reference = 'SCAN-' + Date.now();
    const form = page.getByRole('form', { name: 'Record a certificate' });
    await form.getByLabel('Reference').fill(reference);
    await form.getByLabel('Issued on').fill(new Date().toISOString().slice(0, 10));
    await form.getByRole('button', { name: 'Record certificate' }).click();
    await page.getByRole('link', { name: reference, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(reference);
    await expect(page.getByText('No documents attached.')).toBeVisible();

    await page.getByLabel('Choose a file').setInputFiles({
      name: 'Certificate scan.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n%%EOF\n'),
    });
    await page.getByRole('button', { name: 'Upload file' }).click();
    const link = page.getByRole('link', { name: 'Certificate scan.pdf' });
    await expect(link).toBeVisible();
    const download = await page.request.get((await link.getAttribute('href'))!);
    expect(download.status()).toBe(200);
    expect(await download.body()).toEqual(Buffer.from('%PDF-1.4\n%%EOF\n'));
    await assertAccessible(page);
  });

  test('a compliance officer adds a requirement, sees the calendar and exports the evidence pack', async ({ page }) => {
    await signInAs(page, 'compliance');
    const name = 'E2E check ' + Date.now();
    const created = await page.request.post('/api/compliance/types', {
      data: { name, discipline: 'Test', appliesTo: 'location', frequencyMonths: 12 },
    });
    expect(created.ok()).toBeTruthy();

    await page.goto('/app/compliance');
    await page.getByRole('link', { name: 'Add a requirement' }).click();
    const form = page.getByRole('form', { name: 'Add a requirement' });
    await form.getByRole('combobox', { name: /^Check/ }).selectOption({ label: name });
    await form.getByRole('combobox', { name: /^Place/ }).selectOption({ index: 1 });
    await form.getByRole('combobox', { name: /^Responsible person/ }).selectOption({ index: 1 });
    await form.getByLabel('Contractor').fill('Sparks Electrical Ltd');
    await assertAccessible(page);
    await form.getByRole('button', { name: 'Add requirement' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(name);

    await page.getByRole('link', { name: 'Edit requirement' }).click();
    const edit = page.getByRole('form', { name: 'Edit requirement' });
    await expect(edit.getByRole('combobox', { name: /^Responsible person/ })).not.toHaveValue('');
    await expect(edit.getByLabel('Contractor')).toHaveValue('Sparks Electrical Ltd');
    await edit.getByLabel('Contractor').fill('Volt Services Ltd');
    await assertAccessible(page);
    await edit.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Volt Services Ltd')).toBeVisible();

    await page.goto('/app/compliance?view=calendar');
    await expect(page.getByRole('link', { name: new RegExp(name) })).toBeVisible();
    await assertAccessible(page);

    const pack = await page.request.get('/app/compliance/export');
    expect(pack.ok()).toBeTruthy();
    expect(pack.headers()['content-type']).toContain('text/csv');
    const csv = await pack.text();
    expect(csv).toContain(name);
    expect(csv).toContain('Evidence files kept');
  });

  test('a requester cannot add a requirement or export', async ({ page }) => {
    await signInAs(page, 'requester');
    const response = await page.goto('/app/compliance/new');
    expect(response?.status()).toBe(404);
    expect((await page.request.get('/app/compliance/export')).status()).toBe(404);
    expect((await page.goto('/app/compliance/00000000-0000-4000-8000-000000000000/edit'))?.status()).toBe(404);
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
